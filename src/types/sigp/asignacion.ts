// src/types/sigp/asignacion.ts
//
// P2-2 — ASIGNACIONES MÚLTIPLES (SB1: motor). Un proyecto se ejecuta con
// VARIOS contratistas: cada asignación vive en la subcolección
// `proyectos/{pid}/asignaciones/{aid}` con su contratista (habilitación
// congelada), sus ÁTOMOS (grupos del alcance de la versión aprobada — cada
// uno en UNA sola asignación viva, invariante duro), su modalidad, su
// preliquidación y su liquidación. El ciclo económico baja del proyecto a la
// asignación; el proyecto describe la obra y el cliente.
//
// Principios fijados (decisiones de Giovanny, 03-sep):
//  - Átomo tomado → el builder LANZA, no advierte.
//  - Cobertura incompleta VISIBLE y excluida del indicador (el 95% de
//    Megacenter debe volverse "$45.427.976 sin costear").
//  - Reembolsos con dueño: viven en la asignación (se pagan en SU liquidación).
//  - Cancelación = caso general con valores en cero (incurrido registrado;
//    con plata afuera queda esperando su liquidación).
//  - Bandejas por RESUMEN denormalizado en el padre (patrón `activa` de
//    Tareas); la ficha lee la subcolección y DETECTA desincronización — un
//    resumen que miente sin avisar es peor que no tenerlo.
//  - `valor_alcance` es el CD de los átomos (base del margen) — BASE DISTINTA
//    del `valor_venta` viejo (AIU+IVA): el margen se ROTULA contra su base y
//    las legacy jamás muestran margen como si fuera la base nueva.
//
// Convención: campos Firestore en snake_case español; builders PUROS que
// devuelven el patch exacto (o null / lanzan) — la UI no improvisa writes.

import { Timestamp } from 'firebase/firestore'
import type {
  AlcanceGrupo, CompraReembolso, RetencionLiquidacion, ModalidadContratista,
  Proyecto, EstadoProyecto, AnticipoGirado, CorreccionGiro, ResumenAsignaciones,
  EvaluacionContratista, CriterioEvaluacion, AsignacionProyecto,
  CierreAnticipado, TipoCierreAnticipado,
} from './proyecto'
import { modalidadDe, totalComprasReembolsos, anticipoValorDe, promedioEvaluacion, esPuntajeValido, CRITERIOS_EVALUACION } from './proyecto'
import {
  construirFactura, trazaFacturaDe, cambioFactura, textoFactura, totalConIvaDe, avisoIvaDe,
} from './desgloseFactura'
import type { ModalidadFactura, DesgloseFactura, ComponentesFactura, TrazaFactura } from './desgloseFactura'

// ── Máquina de la asignación ─────────────────────────────────────────────────

export const ESTADOS_ASIGNACION = [
  'asignada',
  'preliquidacion_definida',
  'preliquidacion_aprobada',
  'anticipo_girado',
  // P2-4: SOLO alcanzable por tipo 'administracion_directa' — costo propio
  // estimado y cargado (habilita la ejecución; entra al presupuesto).
  'estimada',
  'liquidada',
  'cancelada',
] as const
export type EstadoAsignacion = (typeof ESTADOS_ASIGNACION)[number]

export const ESTADO_ASIG_LABEL: Record<EstadoAsignacion, string> = {
  asignada: 'Asignada',
  preliquidacion_definida: 'Preliquidación definida',
  preliquidacion_aprobada: 'Preliquidación aprobada',
  anticipo_girado: 'Anticipo girado',
  estimada: 'Costo propio estimado',
  liquidada: 'Liquidada',
  cancelada: 'Cancelada',
}

// ── P2-4: ADMINISTRACIÓN DIRECTA (ejecución con personal propio) ─────────────
//
// El tipo marca la AUSENCIA DEL CICLO DE PAGO — sin aprobación de giro, sin
// anticipo, sin liquidación conciliada (no hay contraparte a quien pagarle).
// NO dice quién ejecuta: la identidad la lleva el CONTRATISTA REAL de la
// asignación — para el personal propio es el registro vivo de NEG
// (contratista_neg_001), la misma identidad con la que los colaboradores se
// habilitan en la app SST. El gate de habilitación APLICA sin excepción
// (decisión Giovanny 04-sep): si la documentación SST propia de NEG cae, que
// la asignación se bloquee es exactamente la señal que ISO 45001 quiere.
// El equivalente de pactado vs. liquidado es ESTIMADO vs. REAL — y ambos se
// conservan (la línea base no se mueve, filosofía Hotfix B).
export const TIPOS_ASIGNACION = ['contratista', 'administracion_directa'] as const
export type TipoAsignacion = (typeof TIPOS_ASIGNACION)[number]

/** Fuente de verdad del tipo — AUSENTE = contratista (42 migradas y las
 *  nuevas: cero backfill). Jamás decidir por el nombre del contratista. */
export const tipoDe = (a: Pick<AsignacionContratista, 'tipo'>): TipoAsignacion =>
  a.tipo ?? 'contratista'

export const ESTADO_ASIG_COLOR: Record<EstadoAsignacion, string> = {
  asignada: 'bg-gray-100 text-gray-600',
  preliquidacion_definida: 'bg-amber-100 text-amber-800',
  preliquidacion_aprobada: 'bg-emerald-100 text-emerald-800',
  anticipo_girado: 'bg-brand-100 text-brand-800',
  estimada: 'bg-brand-100 text-brand-800',
  liquidada: 'bg-gray-200 text-gray-700',
  cancelada: 'bg-rose-100 text-rose-800',
}

/** `cancelada → liquidada` SOLO con plata afuera (incurrido > 0): el cierre
 *  anticipado es el caso general con ceros — al cancelar se registra lo
 *  incurrido y, si hay saldo, se le cuelga el paso de liquidación después. */
export const TRANSICIONES_ASIGNACION: Record<EstadoAsignacion, EstadoAsignacion[]> = {
  // 'estimada' desde asignada: SOLO tipo administracion_directa (builder);
  // los builders de contratista jamás la producen y los de directa jamás
  // producen definida/aprobada/anticipo_girado — fijado por test.
  asignada: ['preliquidacion_definida', 'estimada', 'cancelada'],
  preliquidacion_definida: ['preliquidacion_aprobada', 'cancelada'],
  preliquidacion_aprobada: ['anticipo_girado', 'preliquidacion_definida', 'cancelada'],
  anticipo_girado: ['liquidada', 'preliquidacion_definida', 'cancelada'],
  estimada: ['liquidada', 'cancelada'],   // re-estimar no cambia de estado
  liquidada: [],
  cancelada: ['liquidada'],   // solo con incurrido > 0 (lo valida el builder)
}
// Nota (28-sep): anticipo_girado → preliquidacion_aprobada la produce SOLO
// `patchCorregirAnticipo` al ANULAR un giro registrado por error — no es una
// transición del flujo normal y por eso no vive en el mapa de arriba (que
// gobierna los caminos operativos); el builder es su única vía.

// ── Sub-tipos ────────────────────────────────────────────────────────────────

/** Base contra la que se calcula el margen de la asignación — CONDICIÓN A de
 *  Giovanny: el `valor_alcance` (CD de los átomos) es una base DISTINTA del
 *  `valor_venta` viejo (AIU+IVA); el número de margen sobre una y otra no es
 *  comparable, así que se ROTULA siempre y las legacy no se disfrazan. */
export type BaseMargenAsignacion = 'cd_atomos' | 'venta_total_legacy'

export const ETIQUETA_BASE_MARGEN: Record<BaseMargenAsignacion, string> = {
  cd_atomos: 'sobre el CD de sus actividades (antes de impuestos)',
  venta_total_legacy: 'sobre la venta total del proyecto (base anterior, con impuestos)',
}

export interface PreliquidacionAsignacion {
  /** Base del margen. En asignaciones NUEVAS: Σ subtotales (CD) de los átomos,
   *  congelado al definir. En LEGACY migradas: el `valor_venta` viejo del
   *  proyecto (base anterior) — ver `baseMargenDe`. */
  valor_alcance: number
  /** Base EXPLÍCITA del margen cuando difiere de la que implica `legacy` —
   *  la fija `patchAjustarAtomos` al recalcular `valor_alcance` a CD de los
   *  átomos sobre una migrada (condición A: si la base cambió, el rótulo
   *  cambia con ella; `legacy` queda solo como PROCEDENCIA del badge). */
  base_margen?: BaseMargenAsignacion
  /** Costo de NEG con el contratista = base ANTES de IVA del desglose de
   *  factura (02-dic). */
  valor_contratista: number
  /** % de anticipo — sobre el TOTAL CON IVA del desglose (02-dic). */
  anticipo_pct: number
  /** Desglose IVA/AIU (02-dic): ausente ⇒ 'sin_iva' (migración perezosa). */
  modalidad_factura?: ModalidadFactura
  /** Copia congelada de componentes + derivados (desgloseFactura.ts). */
  desglose_factura?: DesgloseFactura
  observaciones?: Record<string, string>
  definida_por: string
  fecha_definicion: Timestamp
  aprobada_por?: string
  fecha_aprobacion?: Timestamp
  salvedad?: string
  /** LEGACY (pre 28-oct): giro ÚNICO. La migración de los existentes lo mueve
   *  a `giros[0]` y retira este campo; los builders nuevos no lo escriben.
   *  Mientras conviven, TODO consumidor lee por girosDe()/anticipoTotalDe(). */
  anticipo?: AnticipoGirado
  /** CANÓNICO (28-oct — anticipos múltiples): la lista de giros, append-only.
   *  Cada giro con fecha, valor, comprobante y quién lo registró; anulación
   *  por marcador, corrección por traza solo-crecer (ver AnticipoGirado).
   *  Los giran/corrigen SOLO gerencia_administrativa/admin (C2 — quien avala
   *  no paga: gestion_integral fuera, guard en reglas). */
  giros?: AnticipoGirado[]
  costo_ejecutado?: number
  ajuste_pendiente_liquidacion?: boolean
}

// (los pagos del saldo viven en la ASIGNACIÓN, no en la preliquidación —
//  son el hecho final de la liquidación; ver PagoSaldo más abajo)

// ── Anticipos múltiples (28-oct — Parte C del bloque proyección/saldo) ───────
//
// `giros[]` es la forma canónica; `anticipo` (objeto único) es la legacy
// pre-migración. Estos helpers toleran AMBAS: ningún consumidor del valor
// girado lee los campos directo — la suma de giros vivos es EL valor efectivo
// en los cuatro consumidores (saldo de liquidación, guarda de sobre-giro,
// incurrido de cancelación, PDF del contratista).

type PreConGiros = Pick<PreliquidacionAsignacion, 'giros' | 'anticipo'> | undefined | null

export const girosDe = (pre: PreConGiros): AnticipoGirado[] =>
  pre?.giros ?? (pre?.anticipo ? [pre.anticipo] : [])

/** Giros NO anulados — los que suman. */
export const girosVivosDe = (pre: PreConGiros): AnticipoGirado[] =>
  girosDe(pre).filter(g => !g.anulado)

/** Σ girado vivo. */
export const anticipoTotalDe = (pre: PreConGiros): number =>
  girosVivosDe(pre).reduce((s, g) => s + (g.valor || 0), 0)

export const hayAnticipoGirado = (pre: PreConGiros): boolean =>
  girosVivosDe(pre).length > 0

/** Aviso C.4 (28-oct): la suma girada supera el valor ACORDADO TOTAL
 *  (`valor_contratista`). ADVERTENCIA, jamás bloqueo — puede haber razón;
 *  queda en el historial que se registró sabiéndolo. No existe porcentaje
 *  pactado en la casa contra el cual avisar (C1a descartado): el acordado
 *  total es la única cifra con dueño. */
export const giroSobreAcordado = (valorContratista: number, sumaGirada: number): boolean =>
  sumaGirada > valorContratista

/** Valor ACORDADO total contra el que se avisa el sobre-giro (02-dic): lo
 *  RECONOCIDO al contratista = total con IVA del desglose. En sin_iva y en
 *  históricos es valor_contratista, como siempre. Sin desglose derivable
 *  (doc malformado) cae a valor_contratista — es solo el umbral de un AVISO. */
export const acordadoDe = (pre: Pick<PreliquidacionAsignacion, 'valor_contratista' | 'modalidad_factura' | 'desglose_factura'>): number =>
  totalConIvaDe(pre) ?? pre.valor_contratista

const textoSobreAcordado = (suma: number, acordado: number): string =>
  ` · ⚠ GIRO SOBRE EL VALOR ACORDADO — Σ girado (${suma}) supera el valor acordado (${acordado}); registrado con las dos cifras a la vista`

// ── Parte B del bloque (28-oct): pagos del SALDO — el eslabón final ─────────
//
// `liquidada` registra la CONCILIACIÓN (cuánto se debe); esto registra el
// HECHO de que el dinero salió. LISTA desde el día uno [B1] — el saldo hoy se
// paga de una, pero acabamos de pagar el error del campo único con el
// anticipo. Mismo tratamiento que los giros [B4]: append-only, anulación por
// marcador, corrección con traza solo-crecer. Los impuestos de quién/cuándo
// son DE REGLA [B3]: registrado_por == auth.uid, hora de registro DEL
// SERVIDOR, jamás un pago futuro, y `registro_posterior` DERIVADO.
//
// Dic-2026 (hallazgo del PR #321 — un PC con el reloj adelantado no podía
// registrar pagos): la hora de REGISTRO ya no la pone el cliente. Un elemento
// de array no admite serverTimestamp(), así que vive FUERA de la lista, en el
// mapa `pagos_saldo_registro` { "<índice>": serverTimestamp() } de la
// asignación — la regla exige == request.time. La fecha REAL del pago (la
// declara el usuario: una consignación de ayer se digita hoy) es un DÍA DE
// CALENDARIO (`fecha_pago` 'AAAA-MM-DD', no futuro en hora de Colombia) y
// `fecha` queda anclada a las 12:00 de Bogotá de ese día.

export const MEDIOS_PAGO_SALDO = ['transferencia', 'consignacion', 'cheque', 'otro'] as const
export type MedioPagoSaldo = (typeof MEDIOS_PAGO_SALDO)[number]

export interface PagoSaldo {
  /** Fecha REAL del pago [R8] — puede ser pasada (registro posterior).
   *  Desde dic-2026: 12:00 de Bogotá (17:00Z) del día `fecha_pago`. */
  fecha: Timestamp
  /** Día de calendario REAL del pago, 'AAAA-MM-DD' en hora de Colombia
   *  (dic-2026). Ausente en los pagos anteriores (solo `fecha`). */
  fecha_pago?: string
  valor: number
  medio: MedioPagoSaldo
  /** [B2] OBLIGATORIO — y en el registro posterior es cuando MÁS se necesita. */
  comprobante_url: string
  comprobante_nombre?: string
  registrado_por: string
  por_nombre?: string
  /** LEGADO (pagos anteriores a dic-2026): momento del registro según el
   *  reloj del CLIENTE. Los pagos nuevos NO lo llevan (la regla lo rechaza):
   *  su hora de registro es la del servidor, en `pagos_saldo_registro`.
   *  Leer siempre con fechaRegistroPagoSaldoDe. */
  fecha_registro?: Timestamp
  /** DERIVADO [B3/R8]: la fecha real es anterior al día del registro — chip
   *  "registrado después" (rótulo honesto, no castigo). Jamás lo decide el
   *  usuario: lo deriva el builder y la regla exige la coherencia. */
  registro_posterior?: boolean
  /** Anulación SOFT [B4] — el pago queda en la lista fuera de la suma. */
  anulado?: { fecha: Timestamp; por: string; por_nombre?: string; motivo: string }
  /** Correcciones de valor, append-only [B4] (mismo shape que los giros). */
  correcciones?: CorreccionGiro[]
}

export const pagosSaldoDe = (a: Pick<AsignacionContratista, 'pagos_saldo'> | undefined | null): PagoSaldo[] =>
  a?.pagos_saldo ?? []

export const pagosSaldoVivosDe = (a: Pick<AsignacionContratista, 'pagos_saldo'> | undefined | null): PagoSaldo[] =>
  pagosSaldoDe(a).filter(p => !p.anulado)

/** Σ pagado vivo del saldo. */
export const totalPagadoSaldoDe = (a: Pick<AsignacionContratista, 'pagos_saldo'> | undefined | null): number =>
  pagosSaldoVivosDe(a).reduce((s, p) => s + (p.valor || 0), 0)

/** "Saldo pagado" [B1] = Σ pagos vivos >= saldo_final de la liquidación.
 *  Saldo ≤ 0 (nada que pagar / sobre-giro a favor de NEG) cuenta pagado. */
export const saldoPagadoDe = (
  a: Pick<AsignacionContratista, 'pagos_saldo' | 'liquidacion'>,
): boolean => {
  const saldo = a.liquidacion?.saldo_final ?? 0
  return saldo <= 0 || totalPagadoSaldoDe(a) >= saldo
}

/** Lo que falta (puede ser negativo si se pagó de más — visible, jamás
 *  recortado). */
export const saldoRestanteDe = (
  a: Pick<AsignacionContratista, 'pagos_saldo' | 'liquidacion'>,
): number => (a.liquidacion?.saldo_final ?? 0) - totalPagadoSaldoDe(a)

/** [B3] registro posterior = la fecha REAL es de un día ANTERIOR al del
 *  registro (día calendario local — la hora no convierte en "posterior" un
 *  pago de esta mañana). */
// Colombia: UTC−5 fijo, sin horario de verano — el día no depende de la
// zona horaria configurada en el PC (la regla hace la misma cuenta).
const OFFSET_BOGOTA_MS = 5 * 3_600_000
/** Día de calendario en Bogotá ('AAAA-MM-DD') de un instante. */
export const diaBogota = (ms: number): string =>
  new Date(ms - OFFSET_BOGOTA_MS).toISOString().slice(0, 10)
/** 12:00 de Bogotá (= 17:00Z) del día 'AAAA-MM-DD' — el ancla de `fecha`.
 *  NaN si el texto no es un día de calendario válido. */
export const mediodiaBogotaMs = (dia: string): number => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return NaN
  const ms = Date.parse(`${dia}T17:00:00Z`)
  return !Number.isNaN(ms) && diaBogota(ms) === dia ? ms : NaN
}
const diaDe = (t: Timestamp): string => diaBogota(t.toMillis())
export const esRegistroPosterior = (fecha: Timestamp, fechaRegistro: Timestamp): boolean =>
  diaDe(fecha) < diaDe(fechaRegistro)

/** Campo (ruta con punto, para update) del sello de servidor del pago `i`. */
export const campoRegistroPagoSaldo = (i: number): string => `pagos_saldo_registro.${i}`

/** Hora de REGISTRO del pago `i`: la del servidor (mapa) y, para los pagos
 *  anteriores a dic-2026, la del cliente que traía el elemento. */
export const fechaRegistroPagoSaldoDe = (
  a: Pick<AsignacionContratista, 'pagos_saldo' | 'pagos_saldo_registro'>, i: number,
): Timestamp | undefined =>
  a.pagos_saldo_registro?.[String(i)] ?? a.pagos_saldo?.[i]?.fecha_registro

/** Registrar UN pago del saldo [B1][B2][R8] — SOLO sobre `liquidada` de
 *  contratista, con comprobante y valor > 0. No cambia estados: el pago es
 *  el hecho final DENTRO de `liquidada`.
 *  `ahora` es el reloj del CLIENTE y solo sirve para lo DERIVADO (día de hoy
 *  para "no futuro" y registro_posterior, fecha del historial): la hora de
 *  registro la sella el servidor — el caller agrega
 *  `[campoRegistro]: serverTimestamp()` al MISMO update. */
export function patchRegistrarPagoSaldo(
  a: AsignacionContratista,
  datos: { fecha_pago: string; valor: number; medio: MedioPagoSaldo; comprobante_url: string; comprobante_nombre?: string },
  uid: string,
  ahora: Timestamp,
  porNombre?: string,
): { sub: Partial<AsignacionContratista>; campoRegistro: string; indice: number; entradaHistorial: EntradaHistorialAsignacion; totalPagado: number; restante: number; completo: boolean; posterior: boolean } | null {
  if (a.estado !== 'liquidada' || !a.liquidacion) return null
  if (!(a.liquidacion.saldo_final > 0)) return null   // sin saldo no hay qué pagar (incluye sobre-giro a favor de NEG)
  if (tipoDe(a) === 'administracion_directa') return null
  if (!(datos.valor > 0) || !datos.comprobante_url || !MEDIOS_PAGO_SALDO.includes(datos.medio)) return null
  // Jamás un pago futuro [B3] — por DÍA de calendario en Bogotá (la regla
  // hace la misma cuenta con request.time).
  const mediodia = mediodiaBogotaMs(datos.fecha_pago)
  if (Number.isNaN(mediodia)) return null
  if (datos.fecha_pago > diaDe(ahora)) return null
  const fecha = Timestamp.fromMillis(mediodia)
  const posterior = esRegistroPosterior(fecha, ahora)
  const pago: PagoSaldo = {
    fecha, fecha_pago: datos.fecha_pago, valor: datos.valor, medio: datos.medio,
    comprobante_url: datos.comprobante_url,
    ...(datos.comprobante_nombre ? { comprobante_nombre: datos.comprobante_nombre } : {}),
    registrado_por: uid,
    ...(porNombre?.trim() ? { por_nombre: porNombre.trim() } : {}),
    ...(posterior ? { registro_posterior: true } : {}),
  }
  const indice = pagosSaldoDe(a).length
  const pagos = [...pagosSaldoDe(a), pago]
  const totalPagado = pagos.filter(p => !p.anulado).reduce((s, p) => s + (p.valor || 0), 0)
  const saldo = a.liquidacion.saldo_final
  const restante = saldo - totalPagado
  const completo = restante <= 0
  return {
    sub: { pagos_saldo: pagos, fecha_actualizacion: ahora },
    campoRegistro: campoRegistroPagoSaldo(indice), indice,
    totalPagado, restante, completo, posterior,
    entradaHistorial: entrada('liquidada', 'liquidada', uid, ahora,
      `Pago del saldo registrado — ${datos.valor} (${datos.medio}) · pagado ${totalPagado} de ${saldo}` +
      (completo ? ' · SALDO PAGADO' : ` · restante ${restante}`) +
      (totalPagado > saldo ? ' · ⚠ pagado POR ENCIMA del saldo — visible, se reconcilia' : '') +
      (posterior ? ' · registro POSTERIOR (el pago ocurrió antes y el panel se entera después)' : '')),
  }
}

/** Corregir/anular UN pago del saldo [B4] — espejo de patchCorregirAnticipo:
 *  índice (implícito con un solo vivo), corrección con traza solo-crecer,
 *  anulación por marcador. No cambia estados. */
export function patchCorregirPagoSaldo(
  a: AsignacionContratista,
  datos: { valor?: number; anular?: boolean; indice?: number },
  motivo: string,
  uid: string,
  fecha: Timestamp,
  porNombre?: string,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; anula: boolean } | null {
  if (a.estado !== 'liquidada' || !motivo.trim()) return null
  const pagos = pagosSaldoDe(a)
  const vivos = pagos.map((p, i) => (p.anulado ? -1 : i)).filter(i => i >= 0)
  if (vivos.length === 0) return null
  const idx = datos.indice ?? (vivos.length === 1 ? vivos[0] : undefined)
  if (idx == null || !pagos[idx] || pagos[idx].anulado) return null
  const viejo = pagos[idx].valor
  const quien = porNombre?.trim() ? { por_nombre: porNombre.trim() } : {}
  const saldo = a.liquidacion?.saldo_final ?? 0
  if (datos.anular) {
    const pagosN = pagos.map((p, i) => i === idx
      ? { ...p, anulado: { fecha, por: uid, ...quien, motivo: motivo.trim() } } : p)
    const total = pagosN.filter(p => !p.anulado).reduce((s, p) => s + (p.valor || 0), 0)
    return {
      sub: { pagos_saldo: pagosN, fecha_actualizacion: fecha },
      anula: true,
      entradaHistorial: entrada('liquidada', 'liquidada', uid, fecha,
        `ANULACIÓN de pago del saldo — pago ${idx + 1}: ${viejo} → $0 (el pago registrado no ocurrió) · Motivo: ${motivo.trim()} · pagado vigente ${total} de ${saldo}`),
    }
  }
  if (!(datos.valor != null && datos.valor > 0) || datos.valor === viejo) return null
  const pagosN = pagos.map((p, i) => i === idx
    ? {
        ...p, valor: datos.valor!,
        correcciones: [...(p.correcciones ?? []), {
          fecha, por: uid, ...quien, valor_anterior: viejo, valor_nuevo: datos.valor!, motivo: motivo.trim(),
        }],
      }
    : p)
  const total = pagosN.filter(p => !p.anulado).reduce((s, p) => s + (p.valor || 0), 0)
  return {
    sub: { pagos_saldo: pagosN, fecha_actualizacion: fecha },
    anula: false,
    entradaHistorial: entrada('liquidada', 'liquidada', uid, fecha,
      `Corrección de pago del saldo — pago ${idx + 1}: ${viejo} → ${datos.valor} · pagado ${total} de ${saldo} · Motivo: ${motivo.trim()}`),
  }
}

export interface LiquidacionAsignacion {
  liquidacion_anticipada?: boolean
  justificacion_anticipada?: string
  acuerdo_con?: string
  acuerdo_fecha?: Timestamp
  /** Liquidación de una asignación CANCELADA: concilia lo INCURRIDO, no el
   *  valor pactado completo (cierre anticipado). */
  es_cancelacion?: boolean
  mano_obra: number
  compras_reembolsos: CompraReembolso[]
  ajustes_reconocidos: string[]
  retenciones: RetencionLiquidacion[]
  total_final: number
  diferencia: number
  es_igual: boolean
  anticipo_girado: number
  saldo_final: number
  liquidada_por: string
  fecha: Timestamp
  observaciones?: string
}

export interface CancelacionAsignacion {
  fecha: Timestamp
  por: string
  motivo: string
  /** Lo ya incurrido al cancelar — el caso general con valores en cero. */
  incurrido: { anticipo: number; reembolsos: number; total: number }
}

export interface SenalAlcanceAsignacion {
  /** Versión de cotización que produjo el cambio; 0 = ajuste MANUAL de átomos. */
  version: number
  fecha: Timestamp
  atomos_afectados: string[]
}

export interface EntradaHistorialAsignacion {
  de: EstadoAsignacion | null
  a: EstadoAsignacion
  /** uid del autor, o 'sistema' (asignaciones sintetizadas legacy). */
  por: string
  /** Nombre del autor denormalizado al escribir (19-oct, patrón Tareas) —
   *  el del momento del acto; viejas sin él se resuelven por uid en la UI
   *  (utils/sigp/autoria.ts). Los builders NO lo ponen: la UI envuelve la
   *  entrada nueva con `conAutor()` al escribir. */
  por_nombre?: string
  fecha: Timestamp
  motivo?: string
  /** Desglose de factura ANTES/DESPUÉS de una corrección o ajuste que lo
   *  cambia (02-dic) — copia congelada, verificable sin leer el texto. */
  desglose_antes?: TrazaFactura
  desglose_despues?: TrazaFactura
}

/** Doc de `proyectos/{pid}/asignaciones/{aid}`. */
export interface AsignacionContratista {
  id: string
  /** P2-4: 'administracion_directa' = SIN ciclo de pago (ni aprobación, ni
   *  anticipo, ni liquidación conciliada). Ausente = 'contratista'. Leer
   *  SIEMPRE con tipoDe(). Se FIJA al nacer o con patchMarcarAdministracion-
   *  Directa (solo sin economía cargada); después es INMUTABLE (reglas). */
  tipo?: TipoAsignacion
  contratista_id: string
  contratista_nombre: string
  contratista_documento?: string
  habilitacion_snapshot: { estado: string; fuente: string; fecha_consulta: Timestamp }
  /** P2-4 · REGLA DURA DE DATOS (Giovanny, 04-sep): DÍAS TOTALES DEL EQUIPO,
   *  SIN NOMBRES NI DESGLOSE POR PERSONA — un colaborador del panel no tiene
   *  por qué poder deducir el salario de otro (dato personal protegido,
   *  Ley 1581/2012). El panel JAMÁS almacena tarifas: el costo se carga como
   *  TOTAL y quien estima hace la cuenta afuera. La composición del equipo,
   *  si hace falta, va en la NOTA LIBRE (acto deliberado, no campo
   *  estructurado que invite a hacerlo). ⚠ AVISO: nombrar a UNA sola persona
   *  junto a los días y el costo revela su tarifa por división. */
  dias_equipo?: number
  /** P2-4: cierre de la administración directa — los días que REALMENTE se
   *  ocuparon y su costo real. El estimado (preliquidacion.valor_contratista)
   *  queda intacto: presupuestado = estimado, ejecutado = real. El cierre NO
   *  consulta verificaciones_sst (no hay pago que bloquear) — y por decisión
   *  de Giovanny (04-sep) la proyección SST NO SE CREA para administración
   *  directa: el cambio en verificacionesSst.js es superficie de la sesión
   *  SST (avisada, decisión tomada). */
  cierre_directa?: {
    costo_real: number
    dias_reales?: number
    nota?: string
    cerrada_por: string
    fecha: Timestamp
  }
  evaluacion_snapshot?: { puntaje?: number; fecha?: Timestamp; detalle?: string }
  nota_criterio?: string
  /** Átomos: NOMBRES de grupo (legacy, `atomos_nivel` ausente) o CLAVES de
   *  ítem del snapshot (`atomos_nivel: 'item'` — bloque átomo-ítem 29-sep).
   *  Cada átomo vive en ≤1 asignación VIVA (invariante duro del builder; un
   *  ítem JAMÁS se reparte — Giovanny). Un rename de actividad en una
   *  versión de cambio se lee como cancelación+adicional — consecuencia
   *  conocida. */
  atomos: string[]
  /** Nivel de los átomos. AUSENTE = grupo (las migra el script del PR B, que
   *  SALTA las ya marcadas 'item' — re-expandir una clave sería basura). */
  atomos_nivel?: 'grupo' | 'item'
  /** Denormalizado con nivel 'item': los NOMBRES de grupo que sus ítems
   *  tocan — para el rótulo humano y para la señal de alcance de la CF
   *  (que intersecta por grupo y no conoce claves). */
  atomos_grupos?: string[]
  modalidad: ModalidadContratista
  valor_materiales?: number
  estado: EstadoAsignacion
  preliquidacion?: PreliquidacionAsignacion
  liquidacion?: LiquidacionAsignacion
  /** Parte B (28-oct): los PAGOS del saldo — LISTA append-only [B1], el
   *  eslabón final de la cadena (giros → ajustes → saldo → pago). Solo
   *  gerencia_administrativa/admin la escriben [B5]; registrado_por y
   *  fecha_registro los impone la regla [B3]; un pago no se sobrescribe
   *  [B4]. Ver PagoSaldo. */
  pagos_saldo?: PagoSaldo[]
  /** Dic-2026: hora de REGISTRO de cada pago del saldo, sellada por el
   *  SERVIDOR (serverTimestamp — no cabe dentro del array). Clave = índice
   *  del pago en `pagos_saldo`; append-only y == request.time por regla. */
  pagos_saldo_registro?: Record<string, Timestamp>
  /** Parte D (31-oct): SOLICITUDES de anticipo adicional — el giro adicional
   *  pasa a DOS pasos con dos personas: Proyectos SOLICITA (monto propuesto,
   *  motivo de la insuficiencia y el soporte DEL CONTRATISTA) y Gerencia
   *  evalúa: GIRA con fecha real y comprobante por la maquinaria de la
   *  Parte C, o DEVUELVE con motivo (no terminal — editable y reenviable,
   *  patrón OC). Sin aprobación intermedia: la evaluación de Marcela es el
   *  segundo par de ojos. Lista append-only; la máquina del elemento la
   *  imponen los builders + UI (D.3). */
  solicitudes_anticipo?: SolicitudAnticipo[]
  compras_reembolsos: CompraReembolso[]
  /** 21-sep (3a fuera de P2-3): evaluación ISO de reevaluación de proveedores
   *  POR CONTRATISTA — bajó del campo singular del padre al sub-doc. Directas
   *  no se evalúan (NEG no es proveedor que se reevalúe a sí mismo). */
  evaluacion_contratista?: EvaluacionContratista
  alcance_desactualizado?: SenalAlcanceAsignacion
  cancelacion?: CancelacionAsignacion
  /** REGISTRO HISTÓRICO retroactivo (decisión de Giovanny, 03-sep): el pago
   *  ocurrió POR FUERA del panel (la contabilidad lo tiene, el panel no —
   *  caso PRY-2026-024). Se registra con valores cargados y motivo
   *  OBLIGATORIO, en estado `liquidada` (económicamente cerrada), y JAMÁS
   *  simula el flujo de control: sin aprobada_por, sin anticipo, sin objeto
   *  liquidacion — esta marca dice cómo llegó el dato. El costo entra al
   *  indicador y al presupuesto (el objetivo), la honestidad queda escrita.
   *  Mismo principio que `costo_ejecutado` manual, un nivel arriba. */
  registro_historico?: { motivo: string; registrado_por: string; fecha: Timestamp }
  /** Migrada del modelo singular (su preliquidación trae la base ANTERIOR). */
  legacy?: boolean
  asignado_por: string
  fecha: Timestamp
  historial: EntradaHistorialAsignacion[]
  fecha_creacion: Timestamp
  fecha_actualizacion?: Timestamp
}

// El tipo ResumenAsignaciones vive en proyecto.ts (es un campo del proyecto);
// acá se CALCULA (resumenAsignacionesDe) y se AUDITA (detectarDesincronizacion).
export type { ResumenAsignaciones }

// ── Helpers puros ────────────────────────────────────────────────────────────

/** Vivas = no canceladas (las liquidadas SIGUEN cubriendo sus átomos: los
 *  ejecutaron). La cancelación libera los átomos. */
export const asignacionesVivas = (asigs: AsignacionContratista[]): AsignacionContratista[] =>
  asigs.filter(a => a.estado !== 'cancelada')

export const atomosTomados = (asigs: AsignacionContratista[]): Set<string> => {
  const s = new Set<string>()
  for (const a of asignacionesVivas(asigs)) for (const at of a.atomos) s.add(at)
  return s
}

// ── Bloque átomo-ítem (29-sep): el UNIVERSO del alcance ─────────────────────
//
// El átomo asignable baja del grupo al ÍTEM cuando el snapshot trae
// `items_alcance` (nacimientos nuevos + backfill reconciliado); sin él, el
// universo sigue siendo el grupo — LECTURA DUAL permanente, jamás adivinar
// por la forma del string. `atomos_nivel: 'item'` marca las asignaciones
// nuevas; ausente = átomos de grupo (las migra el script del PR B, que SALTA
// las ya marcadas). El invariante no cambia: un átomo (ahora ítem) pertenece
// a lo sumo a una asignación viva — un ítem JAMÁS se reparte (Giovanny).

/** Unidad asignable del universo: un ítem (modo 'item') o un grupo (legacy). */
export interface UnidadAlcance {
  clave: string
  /** Para listas e historial: `código — descripción` (recortada). El ítem
   *  necesita NOMBRE — el código solo obligaba a abrir la cotización en otra
   *  ventana para saber de qué actividad se trata (ajuste 30-oct). */
  etiqueta: string
  /** Texto COMPLETO para tooltips — descripción sin recortar. */
  titulo?: string
  grupo: string
  valor: number
}

/** Contexto del alcance: el array de grupos de siempre (modo grupo, retro-
 *  compatible con todos los callers y tests) o el snapshot con ítems. */
export type ContextoAlcance =
  | AlcanceGrupo[]
  | { alcance?: AlcanceGrupo[]; items_alcance?: { clave: string; codigo?: string; descripcion: string; grupo: string; valor_total: number }[] }

export function universoDe(ctx: ContextoAlcance): { modo: 'item' | 'grupo'; unidades: UnidadAlcance[] } {
  const c = Array.isArray(ctx) ? { alcance: ctx } : ctx
  if (c.items_alcance && c.items_alcance.length > 0) {
    return {
      modo: 'item',
      unidades: c.items_alcance.map(it => {
        const codigo = it.codigo?.trim() ?? ''
        const desc = it.descripcion?.trim() ?? ''
        const corta = desc.length > 60 ? desc.slice(0, 60) + '…' : desc
        return {
          clave: it.clave,
          etiqueta: codigo ? (corta ? `${codigo} — ${corta}` : codigo) : (corta || it.clave),
          ...(desc ? { titulo: codigo ? `${codigo} — ${desc}` : desc } : {}),
          grupo: it.grupo,
          valor: it.valor_total || 0,
        }
      }),
    }
  }
  return {
    modo: 'grupo',
    unidades: (c.alcance ?? []).map(g => ({ clave: g.grupo, etiqueta: g.grupo, grupo: g.grupo, valor: g.subtotal || 0 })),
  }
}

/** Átomos EFECTIVOS de una asignación en el universo dado: los de nivel
 *  'item' van tal cual; los de nivel grupo se EXPANDEN a las claves de los
 *  ítems de sus grupos cuando el universo es de ítems (así una asignación
 *  vieja convive con las nuevas sin migrar nada para leer). */
export function atomosEfectivosDe(
  a: Pick<AsignacionContratista, 'atomos' | 'atomos_nivel'>,
  ctx: ContextoAlcance,
): string[] {
  const u = universoDe(ctx)
  if (u.modo === 'grupo' || a.atomos_nivel === 'item') return a.atomos
  const grupos = new Set(a.atomos)
  return u.unidades.filter(x => grupos.has(x.grupo)).map(x => x.clave)
}

/** Átomos HUÉRFANOS de una asignación: los que ya NO existen en el alcance
 *  vigente (entró una versión de cambio y el ítem salió — caso PRY-2026-058:
 *  la asignación nació contra la v1 de un solo ítem global y la v2/v3 lo
 *  desglosó en 40). Mismo trato que en el corte de obra: se LISTAN aparte,
 *  ni se silencian ni rompen nada, y el ajuste los suelta. */
export const atomosHuerfanosDe = (
  a: Pick<AsignacionContratista, 'atomos' | 'atomos_nivel'>,
  ctx: ContextoAlcance,
): string[] => {
  const u = universoDe(ctx)
  if (u.modo === 'item' && a.atomos_nivel !== 'item') {
    // nivel grupo sobre universo de ítems: huérfano = grupo cuyo NOMBRE ya
    // no existe (sus claves se expanden por grupo, no por clave).
    const grupos = new Set(u.unidades.map(x => x.grupo))
    return a.atomos.filter(g => !grupos.has(g))
  }
  const claves = new Set(u.unidades.map(x => x.clave))
  return a.atomos.filter(at => !claves.has(at))
}

/** Rollup por GRUPO de los átomos de una asignación — la lectura de la
 *  adenda: "¿el subconjunto quedó entero o partido?" de un golpe.
 *  completo = la asignación tiene TODOS los ítems del grupo. En modo grupo
 *  cada átomo es su grupo completo (comportamiento de siempre). */
export function resumenAtomosPorGrupo(
  a: Pick<AsignacionContratista, 'atomos' | 'atomos_nivel'>,
  ctx: ContextoAlcance,
): { grupo: string; tomados: number; total: number; completo: boolean }[] {
  const u = universoDe(ctx)
  if (u.modo === 'grupo') return a.atomos.map(g => ({ grupo: g, tomados: 1, total: 1, completo: true }))
  const efectivos = new Set(atomosEfectivosDe(a, ctx))
  const porGrupo = new Map<string, { tomados: number; total: number }>()
  for (const x of u.unidades) {
    const g = porGrupo.get(x.grupo) ?? { tomados: 0, total: 0 }
    g.total += 1
    if (efectivos.has(x.clave)) g.tomados += 1
    porGrupo.set(x.grupo, g)
  }
  return [...porGrupo.entries()]
    .filter(([, g]) => g.tomados > 0)
    .map(([grupo, g]) => ({ grupo, tomados: g.tomados, total: g.total, completo: g.tomados === g.total }))
}

/** CD de los átomos (Σ valores del universo) — la base del margen. Con
 *  ítems, la suma por ítem; con grupos, los subtotales de siempre. */
export const valorAlcanceDe = (
  atomos: string[], ctx: ContextoAlcance,
  nivel?: AsignacionContratista['atomos_nivel'],
): number => {
  const u = universoDe(ctx)
  const efectivos = (u.modo === 'item' && nivel !== 'item')
    ? atomosEfectivosDe({ atomos, atomos_nivel: nivel }, ctx)
    : atomos
  const porClave = new Map(u.unidades.map(x => [x.clave, x.valor]))
  return efectivos.reduce((s, at) => s + (porClave.get(at) ?? 0), 0)
}

/** CONDICIÓN A: contra qué base está calculado el margen de esta asignación.
 *  La preliquidación puede declarar la suya (`base_margen` — un ajuste de
 *  átomos sobre una migrada recalcula `valor_alcance` a CD y la fija);
 *  sin declaración, `legacy` implica la base anterior. */
export const baseMargenDe = (
  a: Pick<AsignacionContratista, 'legacy' | 'preliquidacion'>,
): BaseMargenAsignacion =>
  a.preliquidacion?.base_margen ?? (a.legacy ? 'venta_total_legacy' : 'cd_atomos')

export interface CoberturaProyecto {
  /** Por GRUPO para la lectura humana: en modo ítem, `subtotal` es la plata
   *  de los ÍTEMS sin asignar de ese grupo y `parcial` dice que el grupo
   *  quedó partido — el arreglo del radar ciego: un grupo de $6M con un solo
   *  ítem de $1M asignado ya no "se declara cubierto"; canta los $5M. */
  sin_asignar: { grupo: string; subtotal: number; items_sin?: number; items_total?: number; parcial?: boolean }[]
  valor_sin_costear: number
  completa: boolean
}

/** Decisión 3: la cobertura incompleta SE VE — cuántas actividades y cuánto
 *  valor están sin costear. Bloque átomo-ítem: por ÍTEM cuando el universo
 *  lo permite, con rollup por grupo para la pantalla. */
export function coberturaDe(ctx: ContextoAlcance, asigs: AsignacionContratista[]): CoberturaProyecto {
  const u = universoDe(ctx)
  const tomados = new Set<string>()
  for (const a of asignacionesVivas(asigs)) for (const at of atomosEfectivosDe(a, ctx)) tomados.add(at)
  const libres = u.unidades.filter(x => !tomados.has(x.clave))
  if (u.modo === 'grupo') {
    const sin = libres.map(x => ({ grupo: x.grupo, subtotal: x.valor }))
    return { sin_asignar: sin, valor_sin_costear: sin.reduce((s, g) => s + g.subtotal, 0), completa: sin.length === 0 }
  }
  const totalPorGrupo = new Map<string, number>()
  for (const x of u.unidades) totalPorGrupo.set(x.grupo, (totalPorGrupo.get(x.grupo) ?? 0) + 1)
  const porGrupo = new Map<string, { subtotal: number; items_sin: number }>()
  for (const x of libres) {
    const g = porGrupo.get(x.grupo) ?? { subtotal: 0, items_sin: 0 }
    g.subtotal += x.valor; g.items_sin += 1
    porGrupo.set(x.grupo, g)
  }
  const sin = [...porGrupo.entries()].map(([grupo, g]) => ({
    grupo, subtotal: g.subtotal, items_sin: g.items_sin,
    items_total: totalPorGrupo.get(grupo) ?? g.items_sin,
    parcial: g.items_sin < (totalPorGrupo.get(grupo) ?? g.items_sin),
  }))
  return { sin_asignar: sin, valor_sin_costear: sin.reduce((s, g) => s + g.subtotal, 0), completa: sin.length === 0 }
}

/** Presupuesto del proyecto = Σ asignaciones vivas (contratista + materiales
 *  NEG en solo_mano_obra) — decisión 4: modalidad por asignación como dato de
 *  entrada, indicador único de salida. */
export const costoPresupuestadoAsignaciones = (asigs: AsignacionContratista[]): number =>
  asignacionesVivas(asigs).reduce((s, a) => {
    const pre = a.preliquidacion
    if (!pre) return s
    return s + pre.valor_contratista + (a.modalidad === 'solo_mano_obra' ? (a.valor_materiales ?? 0) : 0)
  }, 0)

/** Mano de obra + reembolsos de las asignaciones (el componente de contratistas
 *  del costo ejecutado; OCs/menores siguen llegando por compras_proyecto).
 *  P2-4: en una administración directa CERRADA, el costo REAL reemplaza al
 *  estimado en el EJECUTADO (mientras corre, cuenta el estimado — misma
 *  convención del contratista, donde cuenta el pactado). El PRESUPUESTADO
 *  sigue siendo el estimado siempre (costoPresupuestadoAsignaciones). */
export const costoContratistasDe = (asigs: AsignacionContratista[]): number =>
  asignacionesVivas(asigs).reduce((s, a) =>
    s + (a.cierre_directa ? a.cierre_directa.costo_real : (a.preliquidacion?.valor_contratista ?? 0))
      + totalComprasReembolsos(a.compras_reembolsos), 0)

// ── Señal de IMPLAUSIBILIDAD (agregado de Giovanny al SB2) ───────────────────
//
// Post-migración las legacy llevan TODOS los átomos → cobertura "completa" y
// márgenes inflados invisibles. Esta señal DERIVADA los aflora: si el margen
// implícito de una asignación sobre el CD de sus átomos supera el umbral, el
// contratista probablemente NO cubre todo lo que se le atribuyó — el sistema
// dice CUÁLES mirar en vez de depender de que alguien se acuerde. NO excluye
// del indicador (un margen alto puede ser legítimo; decide un humano).
//
// UMBRAL calibrado CON EL DATO (03-sep, 40 preliquidaciones reales; corte
// natural de la distribución entre ~70% y ~64%): con 70 caen CINCO —
// Megacenter 94,1% · Triara 92,0% · PRY-001 86,5% · PRY-040 79,5% ·
// PRY-026 70,1% — y el bloque legítimo de 40–64% (preventivos IHS
// incluidos) queda fuera. Ajustable.
//
// ⚠ POR QUÉ 5 Y NO 7 (corrección 04-sep, dictada por Giovanny): la primera
// calibración listó 7 porque el script crudo de análisis NO restaba los
// materiales NEG en solo_mano_obra; este motor SÍ los resta (un margen alto
// ahí sería falso). Esa diferencia convierte dos falsos positivos en cero:
// PRY-024 (materiales $380M sobre CD $572M → margen real 12,6%) y
// PRY-015 (materiales $22M sobre CD $21,5M → margen real −10,9%).
//
// ⚠ PUNTO CIEGO CONOCIDO (lo más importante del hallazgo — no
// redescubrirlo): PRY-2026-024 salió de la lista con 12,6% y AUN ASÍ tiene
// un problema real — Giovanny confirmó que ahí hay varios contratistas cuya
// mano de obra no está registrada en ninguna parte (se registran como
// asignaciones de REGISTRO HISTÓRICO). Con materiales de $380M el
// presupuesto SE VE razonable aunque falte la mano de obra de dos o tres
// contratistas. Esta señal detecta contratistas que NO CUBREN su alcance;
// NO detecta contratistas que NO EXISTEN en el sistema. Herramienta útil
// con un límite conocido.

export const UMBRAL_MARGEN_IMPLICITO_REVISAR_PCT = 70

/** Margen implícito de la asignación sobre el CD de SUS átomos (recalculado
 *  del alcance VIVO — no de valor_alcance, que en legacy trae la base vieja):
 *  (CD − costo presupuestado de la asignación) / CD × 100. En solo_mano_obra
 *  el costo incluye los materiales NEG (un margen alto ahí sería falso).
 *  null sin preliquidación o sin CD. */
export function margenImplicitoDe(
  a: Pick<AsignacionContratista, 'atomos' | 'atomos_nivel' | 'modalidad' | 'valor_materiales' | 'preliquidacion'>,
  ctx: ContextoAlcance,
): number | null {
  const pre = a.preliquidacion
  if (!pre) return null
  const cd = valorAlcanceDe(a.atomos, ctx, a.atomos_nivel)
  if (cd <= 0) return null
  const costo = pre.valor_contratista + (a.modalidad === 'solo_mano_obra' ? (a.valor_materiales ?? 0) : 0)
  return ((cd - costo) / cd) * 100
}

/** ¿Entra a la lista "revisar cobertura"? (viva, con margen implícito sobre
 *  el umbral). */
export function requiereRevisionCobertura(
  a: AsignacionContratista, ctx: ContextoAlcance,
): boolean {
  if (a.estado === 'cancelada') return false
  const m = margenImplicitoDe(a, ctx)
  return m != null && m >= UMBRAL_MARGEN_IMPLICITO_REVISAR_PCT
}

// ── Parte E (30-oct): el margen EN VIVO, donde se decide ────────────────────
// La palanca del F2.1.c (PR #21) no sobrevivió a la reconstrucción de
// asignaciones (PR #104): el modal nuevo nació sin el cálculo y el control
// quedó solo como señal POSTERIOR (margenImplicitoDe en tarjeta/tablero).
// Esta pieza lo devuelve al momento del tecleo, más exacta que la original:
// la venta es la de los átomos de ESA asignación, al peso desde el
// átomo-por-ítem (#127). Lección de bitácora: lo que no se nombra al
// reconstruir, se pierde en silencio.

export interface MargenEnVivo {
  venta: number
  costo: number
  utilidad: number
  /** % de utilidad sobre la venta; null sin base (venta ≤ 0). */
  margen_pct: number | null
  /** costo > venta: se asigna MÁS de lo que se le cobra al cliente por esos
   *  mismos ítems. Advertencia, jamás bloqueo (puede haber razón). */
  negativo: boolean
  /** margen ≥ umbral de implausibilidad — la MISMA señal del tablero
   *  (probablemente el costo no cubre todo el alcance asignado). */
  implausible: boolean
}

/** Puro: la UI lo recalcula a cada cambio; los builders lo usan para dejar
 *  constancia. `costo` es la canasta completa de la modalidad (contratista
 *  + materiales NEG en solo_mano_obra). */
export function margenEnVivoDe(venta: number, costo: number): MargenEnVivo {
  const utilidad = venta - costo
  const margen_pct = venta > 0 ? (utilidad / venta) * 100 : null
  return {
    venta, costo, utilidad, margen_pct,
    negativo: costo > venta,
    implausible: margen_pct != null && margen_pct >= UMBRAL_MARGEN_IMPLICITO_REVISAR_PCT,
  }
}

/** Constancia para el historial — SOLO cuando hubo aviso (sin ruido en el
 *  caso normal). El que decide lo hizo con las dos cifras a la vista.
 *  Con `anterior` (ajuste de actividades, 30-oct) la constancia dice de
 *  dónde VENÍA el margen — la diferencia entre informar y advertir. */
export function constanciaMargen(m: MargenEnVivo, anterior?: MargenEnVivo): string {
  const fmtPct = (x: MargenEnVivo) => x.margen_pct != null ? `${Math.round(x.margen_pct * 10) / 10}%` : 'sin base'
  const pct = fmtPct(m)
  const venia = anterior ? ` — venía del ${fmtPct(anterior)}` : ''
  if (m.negativo) {
    return ` · ⚠ MARGEN NEGATIVO a la vista al registrar: costo ${m.costo} sobre venta ${m.venta}` +
      ` de sus actividades (${pct}${venia}) — se registró sabiéndolo`
  }
  if (m.implausible) {
    return ` · ⚠ margen ${pct}${venia} ≥ ${UMBRAL_MARGEN_IMPLICITO_REVISAR_PCT}% a la vista al registrar` +
      ' — probablemente el costo no cubre todo el alcance asignado'
  }
  return ''
}

export function resumenAsignacionesDe(
  asigs: AsignacionContratista[], alcance: ContextoAlcance,
): ResumenAsignaciones {
  const cob = coberturaDe(alcance, asigs)
  const por_estado: Partial<Record<EstadoAsignacion, number>> = {}
  for (const a of asigs) por_estado[a.estado] = (por_estado[a.estado] ?? 0) + 1
  return {
    total: asigs.length,
    por_estado,
    items: asigs.map(a => ({
      aid: a.id, contratista_nombre: a.contratista_nombre, estado: a.estado,
      valor_contratista: a.preliquidacion?.valor_contratista ?? 0,
    })),
    cobertura_completa: cob.completa,
    atomos_sin_asignar: cob.sin_asignar.length,
    valor_sin_costear: cob.valor_sin_costear,
    alcance_desactualizado: asigs.filter(a => !!a.alcance_desactualizado && a.estado !== 'cancelada').length,
    anticipos_girados: asigs.filter(a => hayAnticipoGirado(a.preliquidacion) && a.estado !== 'cancelada').length,
    costo_presupuestado: costoPresupuestadoAsignaciones(asigs),
    costo_contratistas: costoContratistasDe(asigs),
    costo_ejecutado_manual: asignacionesVivas(asigs)
      .reduce((s, a) => s + (a.preliquidacion?.costo_ejecutado ?? 0), 0),
    revisar_cobertura: asigs.filter(a => requiereRevisionCobertura(a, alcance)).length,
    // P2-4: directas vivas SIN estimar (para la sub-etapa "costo propio por
    // estimar" — por_estado no distingue tipos)
    directas_por_estimar: asignacionesVivas(asigs)
      .filter(a => tipoDe(a) === 'administracion_directa' && a.estado === 'asignada').length,
    // 21-sep (3a): el hito de cierre "evaluación del contratista" exige TODOS
    // los contratistas evaluados — el modal lee estos contadores del resumen
    // (no carga subs). Directas fuera: NEG no se reevalúa a sí misma.
    contratistas_evaluables: asignacionesVivas(asigs)
      .filter(a => tipoDe(a) !== 'administracion_directa').length,
    contratistas_evaluados: asignacionesVivas(asigs)
      .filter(a => tipoDe(a) !== 'administracion_directa' && !!a.evaluacion_contratista).length,
    // Parte B (28-oct): liquidadas de contratista con saldo > 0 sin pagar —
    // alimenta la cola "Saldos por pagar" y el gate del CIERRE.
    saldos_pendientes: asigs.filter(a =>
      a.estado === 'liquidada' && tipoDe(a) !== 'administracion_directa'
      && (a.liquidacion?.saldo_final ?? 0) > 0 && !saldoPagadoDe(a)).length,
    // Parte D (31-oct): solicitudes de anticipo EN EVALUACIÓN — alimenta la
    // cola de Gerencia en la bandeja (las devueltas no cuentan: la pelota
    // está del lado de Proyectos).
    solicitudes_anticipo_pendientes: asignacionesVivas(asigs).filter(a =>
      solicitudesAnticipoDe(a).some(s => s.estado === 'solicitada')).length,
  }
}

/** CONDICIÓN 1 del resumen (Giovanny): la ficha lee la subcolección — el
 *  detector natural. Si el resumen del padre discrepa, SE VE (banner), no se
 *  prefiere una fuente en silencio. Devuelve las discrepancias legibles. */
export function detectarDesincronizacion(
  resumen: ResumenAsignaciones | undefined, asigs: AsignacionContratista[], alcance: ContextoAlcance,
): string[] {
  if (!resumen) return asigs.length > 0 ? ['el padre no tiene resumen y la subcolección tiene asignaciones'] : []
  const real = resumenAsignacionesDe(asigs, alcance)
  const d: string[] = []
  if (resumen.total !== real.total) d.push(`total: resumen ${resumen.total} vs subcolección ${real.total}`)
  if (resumen.valor_sin_costear !== real.valor_sin_costear)
    d.push(`valor sin costear: resumen ${resumen.valor_sin_costear} vs real ${real.valor_sin_costear}`)
  if (resumen.anticipos_girados !== real.anticipos_girados)
    d.push(`anticipos: resumen ${resumen.anticipos_girados} vs real ${real.anticipos_girados}`)
  if (resumen.costo_presupuestado !== real.costo_presupuestado)
    d.push(`costo presupuestado: resumen ${resumen.costo_presupuestado} vs real ${real.costo_presupuestado}`)
  if (resumen.costo_contratistas !== real.costo_contratistas)
    d.push(`costo contratistas: resumen ${resumen.costo_contratistas} vs real ${real.costo_contratistas}`)
  for (const e of ESTADOS_ASIGNACION) {
    if ((resumen.por_estado[e] ?? 0) !== (real.por_estado[e] ?? 0))
      d.push(`${e}: resumen ${resumen.por_estado[e] ?? 0} vs real ${real.por_estado[e] ?? 0}`)
  }
  return d
}

// ── Sub-etapas de en_preparacion (CONDICIÓN 1: filtrables, no decorativas) ───
//
// "¿Por qué este proyecto no arranca?" se responde FILTRANDO, como hoy.
// Derivación PURA sobre el doc padre solo (resumen + permisos) — la bandeja
// no consulta subcolecciones.

export const SUB_ETAPAS_PREPARACION = [
  'sin_contratista',
  'permisos_en_tramite',
  'preliquidacion_pendiente',
  'costo_propio_por_estimar',
  'por_aprobar',
  'por_girar_anticipo',
  'lista_para_ejecutar',
] as const
export type SubEtapaPreparacion = (typeof SUB_ETAPAS_PREPARACION)[number]

export const SUB_ETAPA_LABEL: Record<SubEtapaPreparacion, string> = {
  sin_contratista: 'Sin contratista',
  permisos_en_tramite: 'Permisos en trámite',
  preliquidacion_pendiente: 'Preliquidación pendiente',
  costo_propio_por_estimar: 'Costo propio por estimar',
  por_aprobar: 'Preliquidación por aprobar',
  por_girar_anticipo: 'Por girar anticipo',
  lista_para_ejecutar: 'Lista para ejecutar',
}

/** Sub-etapa operativa de un proyecto en preparación. Cobertura TOTAL por
 *  construcción (cadena de ifs excluyentes — fijada por test).
 *  P2-4: si TODO lo pendiente-de-economía son directas sin estimar, el chip
 *  dice la verdad ("Costo propio por estimar"); mixto → manda el contratista
 *  (lo más atrasado con acción de terceros). */
export function subEtapaDe(
  p: Pick<Proyecto, 'permisos'> & { resumen_asignaciones?: ResumenAsignaciones },
): SubEtapaPreparacion {
  const r = p.resumen_asignaciones
  if (!r || r.total === 0) return 'sin_contratista'
  if (p.permisos?.estado === 'solicitado') return 'permisos_en_tramite'
  const pe = r.por_estado
  if ((pe.asignada ?? 0) > 0) {
    return (r.directas_por_estimar ?? 0) >= (pe.asignada ?? 0)
      ? 'costo_propio_por_estimar'
      : 'preliquidacion_pendiente'
  }
  if ((pe.preliquidacion_definida ?? 0) > 0) return 'por_aprobar'
  if ((pe.preliquidacion_aprobada ?? 0) > 0) return 'por_girar_anticipo'
  return 'lista_para_ejecutar'
}

/** P2-4 — gate a EJECUCIÓN del proyecto (decisión 3 ampliada): ≥1 anticipo
 *  girado O ≥1 administración directa ESTIMADA. Sin la segunda vía, un
 *  proyecto 100% personal propio (caso Microlink) jamás podría arrancar. */
export const habilitaEjecucionDe = (r?: ResumenAsignaciones): boolean =>
  (r?.anticipos_girados ?? 0) >= 1 || ((r?.por_estado?.estimada ?? 0) >= 1)

/** Estados del PROYECTO que pertenecen a la etapa de preparación (v2 los
 *  colapsa en `en_preparacion`). */
export const ESTADOS_PREPARACION_PROYECTO = new Set([
  'creado', 'contratista_asignado', 'permisos_en_tramite',
  'preliquidacion_definida', 'preliquidacion_aprobada', 'anticipo_girado',
])

/** Sub-etapa de un proyecto EN PREPARACIÓN, unificada para ambos mundos —
 *  con resumen (migrado/multi) deriva de las asignaciones (subEtapaDe);
 *  legacy deriva del estado del padre. Un solo filtro responde "¿por qué no
 *  arranca?" sin importar si el proyecto migró. null fuera de preparación. */
export function subEtapaProyectoDe(
  p: Pick<Proyecto, 'permisos' | 'estado'> & { resumen_asignaciones?: ResumenAsignaciones },
): SubEtapaPreparacion | null {
  if (!ESTADOS_PREPARACION_PROYECTO.has(p.estado)) return null
  if (p.resumen_asignaciones) return subEtapaDe(p)
  switch (p.estado) {
    case 'creado': return 'sin_contratista'
    case 'contratista_asignado': return 'preliquidacion_pendiente'
    case 'permisos_en_tramite': return 'permisos_en_tramite'
    case 'preliquidacion_definida': return 'por_aprobar'
    case 'preliquidacion_aprobada': return 'por_girar_anticipo'
    default: return 'lista_para_ejecutar'   // anticipo_girado
  }
}

// ── Builders (todos puros: validan y devuelven el patch exacto, o lanzan/null) ─

const entrada = (
  de: EstadoAsignacion | null, a: EstadoAsignacion, por: string, fecha: Timestamp, motivo?: string,
): EntradaHistorialAsignacion => ({ de, a, por, fecha, ...(motivo ? { motivo } : {}) })

/**
 * Construye una asignación nueva. LANZA (no advierte) si:
 *  - el contratista no está habilitado (gate no-solo-UI, igual que siempre)
 *  - los átomos están vacíos, no existen en el alcance, o alguno YA está
 *    tomado por una asignación viva (invariante duro — decisión 2)
 *  - modalidad solo_mano_obra sin presupuesto de materiales.
 */
/** Validación común de átomos contra el universo (bloque átomo-ítem):
 *  existen, y ninguno está tomado por una asignación VIVA — comparando en el
 *  MISMO universo (las existentes de nivel grupo se expanden a claves).
 *  Devuelve los metadatos del nivel para persistir. */
function validarAtomos(
  atomos: string[], ctx: ContextoAlcance, existentes: AsignacionContratista[],
): { nivel?: 'item'; grupos?: string[]; etiquetas: string[] } {
  const u = universoDe(ctx)
  const porClave = new Map(u.unidades.map(x => [x.clave, x]))
  // 08-nov (caso PRY-2026-058): las claves son identificadores internos — un
  // uuid en un error no le sirve a nadie. Se agregan y se dice QUÉ HACER.
  const faltantes = atomos.filter(at => !porClave.has(at))
  if (faltantes.length > 0)
    throw new Error(`${faltantes.length} actividad(es) seleccionada(s) ya no existe(n) en el alcance vigente (entró un cambio de alcance posterior) — usa «Ajustar actividades asignadas» para soltarlas y tomar las del alcance nuevo`)
  const tomados = new Set<string>()
  for (const a of asignacionesVivas(existentes)) for (const at of atomosEfectivosDe(a, ctx)) tomados.add(at)
  for (const at of atomos) {
    if (tomados.has(at)) {
      const et = porClave.get(at)?.etiqueta ?? at
      throw new Error(`«${et}» ya está asignada a otro contratista`)
    }
  }
  const etiquetas = atomos.map(at => porClave.get(at)?.etiqueta ?? at)
  if (u.modo === 'item') {
    const grupos = [...new Set(atomos.map(at => porClave.get(at)!.grupo))]
    return { nivel: 'item', grupos, etiquetas }
  }
  return { etiquetas }
}

export function construirAsignacionMulti(
  contratista: { id: string; nombre: string; nit?: string; cedula?: string; estado: string },
  atomos: string[],
  modalidad: ModalidadContratista,
  valorMateriales: number | undefined,
  ctx: ContextoAlcance,
  existentes: AsignacionContratista[],
  uid: string,
  fecha: Timestamp,
  notaCriterio?: string,
  // P2-4: 'administracion_directa' = sin ciclo de pago. La identidad la
  // lleva el contratista REAL igual (para personal propio: el registro de
  // NEG) y el gate de habilitación aplica SIN excepción.
  tipo?: TipoAsignacion,
): Omit<AsignacionContratista, 'id'> {
  if (contratista.estado !== 'activo')
    throw new Error('Solo se pueden asignar contratistas habilitados (estado activo)')
  if (atomos.length === 0)
    throw new Error('La asignación necesita al menos una actividad del alcance')
  const v = validarAtomos(atomos, ctx, existentes)
  if (modalidad === 'solo_mano_obra' && !(valorMateriales !== undefined && valorMateriales >= 0))
    throw new Error('La modalidad solo mano de obra exige el presupuesto de materiales de NEG')
  const documento = contratista.nit || contratista.cedula
  return {
    ...(tipo ? { tipo } : {}),
    contratista_id: contratista.id,
    contratista_nombre: contratista.nombre,
    ...(documento ? { contratista_documento: documento } : {}),
    habilitacion_snapshot: {
      estado: contratista.estado,
      fuente: 'contratistas.estado — habilitación administrada por Gestión Administrativa',
      fecha_consulta: fecha,
    },
    atomos: [...atomos],
    ...(v.nivel ? { atomos_nivel: v.nivel, atomos_grupos: v.grupos } : {}),
    modalidad,
    ...(modalidad === 'solo_mano_obra' ? { valor_materiales: valorMateriales } : {}),
    estado: 'asignada',
    compras_reembolsos: [],
    asignado_por: uid,
    fecha,
    historial: [entrada(null, 'asignada', uid, fecha,
      (tipo === 'administracion_directa' ? 'ADMINISTRACIÓN DIRECTA (personal propio, sin ciclo de pago) — ' : '') +
      `Asignación de ${contratista.nombre} — ${atomos.length} ${v.nivel ? 'ítem(s)' : 'actividad(es)'}: ${v.etiquetas.join(' · ')}` +
      (notaCriterio?.trim() ? ` · Criterio: ${notaCriterio.trim()}` : ''))],
    ...(notaCriterio?.trim() ? { nota_criterio: notaCriterio.trim() } : {}),
    fecha_creacion: fecha,
  }
}

/**
 * REGISTRO HISTÓRICO retroactivo — contratista al que YA se le pagó por fuera
 * del panel (caso PRY-2026-024: el pago ocurrió, la contabilidad lo tiene, el
 * panel no). Hacerlo pasar por definir → aprobar → girar → liquidar sería
 * FINGIR que un control ocurrió cuando no ocurrió; este builder registra el
 * hecho sin simular el flujo:
 *  - nace `liquidada` (económicamente cerrada — cubre sus átomos, entra a
 *    costo presupuestado/contratistas, cero pendientes en bandeja)
 *  - SIN aprobada_por, SIN anticipo, SIN objeto liquidacion — la marca
 *    `registro_historico` (con motivo OBLIGATORIO) dice cómo llegó el dato
 *  - solo para lo YA pagado y cerrado; un contratista aún activo/con saldo
 *    entra por el flujo normal de aquí en adelante
 *  - NO exige contratista habilitado: el gate controla decisiones futuras,
 *    no hechos pasados — el snapshot registra el estado ACTUAL, honesto
 *  - en solo_mano_obra los materiales NEG son opcionales (si no se conocen,
 *    0 y el motivo lo explica — jamás un número inventado)
 * Invariantes de átomos idénticos al builder normal (≤1 asignación viva).
 * Mismo principio que `costo_ejecutado` manual, un nivel arriba.
 */
export function construirAsignacionHistorica(
  contratista: { id: string; nombre: string; nit?: string; cedula?: string; estado: string },
  atomos: string[],
  modalidad: ModalidadContratista,
  valorMateriales: number | undefined,
  valorPagado: number,
  motivo: string,
  alcance: ContextoAlcance,
  existentes: AsignacionContratista[],
  uid: string,
  fecha: Timestamp,
): Omit<AsignacionContratista, 'id'> {
  if (!motivo.trim())
    throw new Error('El registro histórico exige un motivo (por qué el pago ocurrió por fuera del panel)')
  if (!(valorPagado > 0))
    throw new Error('El registro histórico exige el valor realmente pagado (> 0)')
  if (atomos.length === 0)
    throw new Error('La asignación necesita al menos una actividad del alcance')
  const v = validarAtomos(atomos, alcance, existentes)
  const documento = contratista.nit || contratista.cedula
  return {
    contratista_id: contratista.id,
    contratista_nombre: contratista.nombre,
    ...(documento ? { contratista_documento: documento } : {}),
    habilitacion_snapshot: {
      estado: contratista.estado,
      fuente: 'contratistas.estado — estado ACTUAL al registrar (histórico: no aplica gate)',
      fecha_consulta: fecha,
    },
    atomos: [...atomos],
    ...(v.nivel ? { atomos_nivel: v.nivel, atomos_grupos: v.grupos } : {}),
    modalidad,
    ...(modalidad === 'solo_mano_obra' ? { valor_materiales: valorMateriales ?? 0 } : {}),
    estado: 'liquidada',
    preliquidacion: {
      valor_alcance: valorAlcanceDe(atomos, alcance, v.nivel),
      base_margen: 'cd_atomos',
      valor_contratista: valorPagado,
      anticipo_pct: 0,
      definida_por: uid,
      fecha_definicion: fecha,
      // SIN aprobada_por / SIN anticipo — esos controles NO ocurrieron.
    },
    compras_reembolsos: [],
    registro_historico: { motivo: motivo.trim(), registrado_por: uid, fecha },
    asignado_por: uid,
    fecha,
    historial: [entrada(null, 'liquidada', uid, fecha,
      `REGISTRO HISTÓRICO retroactivo — pagado por fuera del panel (${v.etiquetas.join(' · ')}, ` +
      `valor pagado cargado a mano). Motivo: ${motivo.trim()}. ` +
      'No siguió el flujo definir → aprobar → girar → liquidar.')],
    fecha_creacion: fecha,
  }
}

// ── P2-4: builders de la ADMINISTRACIÓN DIRECTA ──────────────────────────────
//
// ⚠ SIN APROBACIÓN DE GERENCIA — POR DISEÑO, NO POR DESCUIDO (decisión de
// Giovanny, 04-sep): no hay giro a terceros ni orden de pago que derive de la
// estimación; pedir aprobación agregaría fricción a algo que no mueve plata
// (y ya sabemos qué le pasa a lo que tiene fricción de más — lección de
// Compras). EL CONTROL EN AUSENCIA DE APROBACIÓN ES: (1) la señal de
// implausibilidad, que actúa justo en la dirección peligrosa — "estimé tres
// días de mi gente para un alcance de $50 millones" dispara el margen
// implícito y cae en 'revisar' —; y (2) la traza completa del historial
// (quién estimó/cerró, cuándo, con qué números y por qué se re-estimó).

/** Marca como administración directa una asignación EXISTENTE (caso Microlink:
 *  el dato no está mal, está INCOMPLETO — el contratista es correcto, falta el
 *  tipo). Solo donde el tipo no estaba fijado y SIN economía cargada; después
 *  el tipo es inmutable (reglas). Jamás se cancela/recrea: el historial de la
 *  migración se conserva. */
export function patchMarcarAdministracionDirecta(
  a: AsignacionContratista, uid: string, fecha: Timestamp,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion } | null {
  if (a.tipo !== undefined) return null
  if (a.preliquidacion || a.liquidacion || a.cierre_directa) return null
  if (a.estado !== 'asignada') return null
  return {
    sub: { tipo: 'administracion_directa', fecha_actualizacion: fecha },
    entradaHistorial: entrada('asignada', 'asignada', uid, fecha,
      'Marcada como ADMINISTRACIÓN DIRECTA (personal propio) — sin ciclo de pago: ' +
      'ni aprobación de giro, ni anticipo, ni liquidación conciliada. ' +
      'La identidad la lleva el contratista de la asignación.'),
  }
}

/** Estimar (o RE-estimar, con motivo) el costo del equipo propio. El costo se
 *  carga como TOTAL — el panel jamás almacena tarifas (regla dura del campo
 *  dias_equipo). Siembra la preliquidación con base cd_atomos y anticipo 0;
 *  SIN aprobada_por y SIN anticipo, jamás. Resuelve la señal de alcance si
 *  estaba puesta (estimar de nuevo ES revisar — patrón corregir). */
export function patchEstimarDirecta(
  a: AsignacionContratista,
  costoEstimado: number,
  diasEquipo: number | undefined,
  alcance: ContextoAlcance,
  uid: string,
  fecha: Timestamp,
  motivo?: string,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; resuelveSenal: boolean; margen: MargenEnVivo } | null {
  if (tipoDe(a) !== 'administracion_directa') return null
  if (a.estado !== 'asignada' && a.estado !== 'estimada') return null
  if (!(costoEstimado > 0)) return null
  const reEstima = a.estado === 'estimada'
  if (reEstima && !motivo?.trim()) return null   // re-estimar exige motivo
  const pre: PreliquidacionAsignacion = {
    valor_alcance: valorAlcanceDe(a.atomos, alcance, a.atomos_nivel),
    base_margen: 'cd_atomos',
    valor_contratista: costoEstimado,
    anticipo_pct: 0,
    definida_por: uid,
    fecha_definicion: fecha,
  }
  const margen = margenEnVivoDe(pre.valor_alcance, costoEstimado)
  return {
    sub: {
      estado: 'estimada', preliquidacion: pre,
      ...(diasEquipo !== undefined && diasEquipo > 0 ? { dias_equipo: diasEquipo } : {}),
      fecha_actualizacion: fecha,
    },
    resuelveSenal: !!a.alcance_desactualizado,
    margen,
    entradaHistorial: entrada(a.estado, 'estimada', uid, fecha,
      (reEstima
        ? `RE-estimación del costo propio — ${a.preliquidacion?.valor_contratista ?? '—'} → ${costoEstimado} · Motivo: ${motivo!.trim()}`
        : `Costo propio ESTIMADO: ${costoEstimado}`) +
      (diasEquipo ? ` · ${diasEquipo} días del equipo (referencia)` : '') +
      (a.alcance_desactualizado ? ' · resuelve la señal de alcance desactualizado' : '') +
      ' · sin aprobación por diseño: el control es la señal de implausibilidad + esta traza' +
      constanciaMargen(margen)),
  }
}

/** Cerrar la administración directa con el costo REAL (los días que realmente
 *  se ocuparon — el equivalente del pactado vs. liquidado). El estimado queda
 *  intacto; el ejecutado pasa a usar el real (costoContratistasDe). SIN gate
 *  SST y SIN gate financiero: no sale dinero a terceros. */
export function patchCerrarDirecta(
  a: AsignacionContratista,
  costoReal: number,
  diasReales: number | undefined,
  nota: string | undefined,
  uid: string,
  fecha: Timestamp,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion } | null {
  if (tipoDe(a) !== 'administracion_directa') return null
  if (a.estado !== 'estimada') return null
  if (!(costoReal >= 0)) return null
  const estimado = a.preliquidacion?.valor_contratista ?? 0
  return {
    sub: {
      estado: 'liquidada',
      cierre_directa: {
        costo_real: costoReal,
        ...(diasReales !== undefined && diasReales > 0 ? { dias_reales: diasReales } : {}),
        ...(nota?.trim() ? { nota: nota.trim() } : {}),
        cerrada_por: uid, fecha,
      },
      fecha_actualizacion: fecha,
    },
    entradaHistorial: entrada('estimada', 'liquidada', uid, fecha,
      `Administración directa CERRADA — estimado ${estimado} · real ${costoReal}` +
      (diasReales ? ` · ${diasReales} días reales` : '') +
      (nota?.trim() ? ` · ${nota.trim()}` : '')),
  }
}

/** Definir (o redefinir antes de aprobar) la preliquidación de la asignación.
 *  `valor_alcance` = CD de SUS átomos, congelado aquí (base del margen). */
export function patchDefinirPreliquidacion(
  a: AsignacionContratista,
  datos: {
    /** OBLIGATORIA y sin default (02-dic): sin ella el builder devuelve null. */
    modalidad_factura: ModalidadFactura | undefined
    /** Componentes del desglose según la modalidad (desgloseFactura.ts). */
    componentes: ComponentesFactura
    anticipo_pct: number
    observaciones?: Record<string, string>
  },
  alcance: ContextoAlcance,
  uid: string,
  fecha: Timestamp,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; margen: MargenEnVivo } | null {
  // P2-4: una administración directa no lleva el ciclo de pago — su economía
  // entra por patchEstimarDirecta (los builders de cada tipo no se cruzan).
  if (tipoDe(a) === 'administracion_directa') return null
  if (a.estado !== 'asignada' && a.estado !== 'preliquidacion_definida') return null
  // 02-dic: el valor del contratista SALE del desglose (base antes de IVA) —
  // jamás se digita aparte y diverge.
  const factura = construirFactura(datos.modalidad_factura, datos.componentes)
  if (!factura) return null
  const pre: PreliquidacionAsignacion = {
    valor_alcance: valorAlcanceDe(a.atomos, alcance, a.atomos_nivel),
    valor_contratista: factura.valor_contratista,
    anticipo_pct: datos.anticipo_pct,
    modalidad_factura: factura.modalidad_factura,
    desglose_factura: factura.desglose_factura,
    ...(datos.observaciones ? { observaciones: datos.observaciones } : {}),
    definida_por: uid,
    fecha_definicion: fecha,
    // conserva costo/ajuste si redefinen (no aplica antes de aprobar, defensivo)
    ...(a.preliquidacion?.costo_ejecutado ? { costo_ejecutado: a.preliquidacion.costo_ejecutado } : {}),
  }
  // Parte E: el margen que el gestor tenía A LA VISTA al definir — constancia
  // solo si hubo aviso (negativo o implausible); el flag lo deriva el builder.
  const margen = margenEnVivoDe(pre.valor_alcance,
    pre.valor_contratista + (a.modalidad === 'solo_mano_obra' ? (a.valor_materiales ?? 0) : 0))
  const traza = trazaFacturaDe(pre)
  const aviso = avisoIvaDe(factura.modalidad_factura, factura.desglose_factura)
  return {
    sub: { estado: 'preliquidacion_definida', preliquidacion: pre, fecha_actualizacion: fecha },
    margen,
    entradaHistorial: {
      ...entrada(a.estado, 'preliquidacion_definida', uid, fecha,
        `Preliquidación definida — contratista ${pre.valor_contratista} · alcance (CD) ${pre.valor_alcance}` +
        ` · factura ${textoFactura(traza)}` +
        (aviso ? textoAvisoIva(aviso) : '') +
        constanciaMargen(margen)),
      desglose_despues: traza,
    },
  }
}

/** Constancia del aviso IVA ≠ 19 % (no bloquea; queda dicho con las cifras). */
const textoAvisoIva = (av: { iva: number; esperado: number; base_gravable: number }): string =>
  ` · ⚠ IVA ${av.iva} ≠ 19 % de su base gravable ${av.base_gravable} (esperado ${Math.round(av.esperado)}) — registrado sabiéndolo`

/** Aprobar (titular sin salvedad; respaldo GG/GI/admin CON salvedad — quién
 *  puede qué lo juzgan UI y regla, como siempre). */
export function patchAprobarPreliquidacion(
  a: AsignacionContratista, uid: string, fecha: Timestamp, salvedad?: string,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion } | null {
  if (a.estado !== 'preliquidacion_definida' || !a.preliquidacion) return null
  const { salvedad: _vieja, ...base } = a.preliquidacion
  const pre: PreliquidacionAsignacion = {
    ...base, aprobada_por: uid, fecha_aprobacion: fecha,
    ...(salvedad?.trim() ? { salvedad: salvedad.trim() } : {}),
  }
  return {
    sub: { estado: 'preliquidacion_aprobada', preliquidacion: pre, fecha_actualizacion: fecha },
    entradaHistorial: entrada('preliquidacion_definida', 'preliquidacion_aprobada', uid, fecha,
      salvedad?.trim() ? `Aprobada por RESPALDO — SALVEDAD: ${salvedad.trim()}` : 'Preliquidación aprobada'),
  }
}

/** PRIMER giro (o re-giro tras anular todos): transiciona a `anticipo_girado`.
 *  Desde el 28-oct escribe la forma CANÓNICA `giros[]` (el estado es el hito
 *  del PRIMER giro — C.3 del bloque; los siguientes van por
 *  patchGirarAnticipoAdicional sin mover el estado). Si venía la forma legacy
 *  (anticipo singular — solo giros anulados pueden dejar el estado en
 *  aprobada), pasa convertida: el giro nuevo se APPENDEA, jamás pisa. */
export function patchGirarAnticipo(
  a: AsignacionContratista,
  anticipo: AnticipoGirado,
  uid: string,
  fecha: Timestamp,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; sobreAcordado: boolean } | null {
  if (a.estado !== 'preliquidacion_aprobada' || !a.preliquidacion) return null
  if (!(anticipo.valor > 0)) return null
  const pre = a.preliquidacion
  const giros = [...girosDe(pre), anticipo]
  const { anticipo: _legacy, ...sinLegacy } = pre
  const suma = giros.filter(g => !g.anulado).reduce((s, g) => s + (g.valor || 0), 0)
  const sobreAcordado = giroSobreAcordado(acordadoDe(pre), suma)
  return {
    sub: {
      estado: 'anticipo_girado',
      preliquidacion: { ...sinLegacy, giros },
      fecha_actualizacion: fecha,
    },
    sobreAcordado,
    entradaHistorial: entrada('preliquidacion_aprobada', 'anticipo_girado', uid, fecha,
      `Anticipo girado — ${anticipo.valor}` +
      (sobreAcordado ? textoSobreAcordado(suma, acordadoDe(pre)) : '')),
  }
}

/** Giro ADICIONAL (28-oct — el caso real: el contratista pide un segundo
 *  anticipo y el modelo de campo único no tenía dónde ponerle fecha y
 *  comprobante propios). Sobre `anticipo_girado`, SIN mover el estado (el
 *  hito es el primer giro). C1(b): exige el MOTIVO de la insuficiencia Y el
 *  comprobante del giro — cuando más se necesita el soporte es cuando se gira
 *  de más. Devuelve la suma y el aviso sobre-acordado (C.4). */
export function patchGirarAnticipoAdicional(
  a: AsignacionContratista,
  giro: AnticipoGirado,
  uid: string,
  fecha: Timestamp,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; numero: number; suma: number; sobreAcordado: boolean } | null {
  const pre = a.preliquidacion
  if (a.estado !== 'anticipo_girado' || !pre || !hayAnticipoGirado(pre)) return null
  if (!(giro.valor > 0)) return null
  if (!giro.motivo?.trim() || !giro.evidencia_url) return null
  const giros = [...girosDe(pre), { ...giro, motivo: giro.motivo.trim() }]
  const { anticipo: _legacy, ...sinLegacy } = pre
  const suma = giros.filter(g => !g.anulado).reduce((s, g) => s + (g.valor || 0), 0)
  const sobreAcordado = giroSobreAcordado(acordadoDe(pre), suma)
  return {
    sub: { preliquidacion: { ...sinLegacy, giros }, fecha_actualizacion: fecha },
    numero: giros.length,
    suma,
    sobreAcordado,
    entradaHistorial: entrada('anticipo_girado', 'anticipo_girado', uid, fecha,
      `Anticipo ADICIONAL girado — ${giro.valor} (giro ${giros.length}) · Σ girado ${suma}` +
      ` · Motivo de la insuficiencia: ${giro.motivo.trim()}` +
      (sobreAcordado ? textoSobreAcordado(suma, acordadoDe(pre)) : '')),
  }
}

// ── Parte D (31-oct): SOLICITUD de anticipo adicional — dos pasos, dos
//    personas (calca el flujo de OC). Solo aplica al giro ADICIONAL: el
//    primer anticipo viene pactado desde la preliquidación y no se toca. ───

export interface SolicitudAnticipo {
  estado: 'solicitada' | 'devuelta' | 'girada'
  monto_propuesto: number
  /** El motivo de la insuficiencia (C1b) — por qué lo girado no alcanza. */
  motivo: string
  /** SOPORTE 1 — del CONTRATISTA: prueba POR QUÉ hace falta (obligatorio).
   *  DISTINTO y SEPARADO del comprobante del giro (soporte 2, que prueba que
   *  SE PAGÓ y vive en giros[].evidencia_url) — jamás un campo compartido. */
  soporte_contratista_url: string
  soporte_contratista_nombre?: string
  solicitado_por: string
  por_nombre?: string
  fecha_solicitud: Timestamp
  /** Devolución NO terminal (patrón OC rechazada): vuelve con el motivo
   *  VISIBLE; editable y reenviable. Conserva la ÚLTIMA; la cadena completa
   *  vive en el historial de la asignación. */
  devolucion?: { fecha: Timestamp; por: string; por_nombre?: string; motivo: string }
  /** Al girar: puntero al giro RESULTANTE en giros[] (la solicitud no guarda
   *  el dinero — lo guarda la lista de giros, con la maquinaria de la C). */
  giro_indice?: number
  girada?: { fecha: Timestamp; por: string; por_nombre?: string }
}

export const solicitudesAnticipoDe = (
  a: Pick<AsignacionContratista, 'solicitudes_anticipo'>,
): SolicitudAnticipo[] => a.solicitudes_anticipo ?? []

/** Índice de la solicitud EN VUELO (solicitada o devuelta) — a lo sumo una. */
export const solicitudAnticipoVivaDe = (
  a: Pick<AsignacionContratista, 'solicitudes_anticipo'>,
): number => solicitudesAnticipoDe(a).findIndex(s => s.estado === 'solicitada' || s.estado === 'devuelta')

/** PASO 1 — Proyectos SOLICITA (roles que gestionan; la regla no lo acota:
 *  quien no puede escribir giros tampoco puede convertir esto en plata).
 *  Solo sobre `anticipo_girado` con giro vigente (es el ADICIONAL), con
 *  monto > 0, motivo y soporte del contratista OBLIGATORIOS, y a lo sumo
 *  UNA solicitud en vuelo. */
export function patchSolicitarAnticipo(
  a: AsignacionContratista,
  datos: { monto_propuesto: number; motivo: string; soporte_url: string; soporte_nombre?: string },
  uid: string,
  fecha: Timestamp,
  porNombre?: string,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion } | null {
  if (tipoDe(a) === 'administracion_directa') return null
  if (a.estado !== 'anticipo_girado' || !a.preliquidacion || !hayAnticipoGirado(a.preliquidacion)) return null
  if (!(datos.monto_propuesto > 0) || !datos.motivo.trim() || !datos.soporte_url) return null
  if (solicitudAnticipoVivaDe(a) >= 0) return null   // una a la vez
  const solicitud: SolicitudAnticipo = {
    estado: 'solicitada',
    monto_propuesto: datos.monto_propuesto,
    motivo: datos.motivo.trim(),
    soporte_contratista_url: datos.soporte_url,
    ...(datos.soporte_nombre ? { soporte_contratista_nombre: datos.soporte_nombre } : {}),
    solicitado_por: uid,
    ...(porNombre?.trim() ? { por_nombre: porNombre.trim() } : {}),
    fecha_solicitud: fecha,
  }
  return {
    sub: { solicitudes_anticipo: [...solicitudesAnticipoDe(a), solicitud], fecha_actualizacion: fecha },
    entradaHistorial: entrada(a.estado, a.estado, uid, fecha,
      `SOLICITUD de anticipo adicional — ${datos.monto_propuesto} · Motivo de la insuficiencia: ${datos.motivo.trim()}` +
      ' · con soporte del contratista · queda en evaluación de Gerencia Administrativa'),
  }
}

/** Gerencia DEVUELVE con motivo (como devuelve una OC) — NO terminal. */
export function patchDevolverSolicitudAnticipo(
  a: AsignacionContratista,
  motivo: string,
  uid: string,
  fecha: Timestamp,
  porNombre?: string,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion } | null {
  if (!motivo.trim()) return null
  const i = solicitudAnticipoVivaDe(a)
  const s = solicitudesAnticipoDe(a)[i]
  if (!s || s.estado !== 'solicitada') return null
  const lista = [...solicitudesAnticipoDe(a)]
  lista[i] = {
    ...s, estado: 'devuelta',
    devolucion: { fecha, por: uid, ...(porNombre?.trim() ? { por_nombre: porNombre.trim() } : {}), motivo: motivo.trim() },
  }
  return {
    sub: { solicitudes_anticipo: lista, fecha_actualizacion: fecha },
    entradaHistorial: entrada(a.estado, a.estado, uid, fecha,
      `Solicitud de anticipo DEVUELTA — ${s.monto_propuesto} · Motivo de la devolución: ${motivo.trim()}` +
      ' · vuelve a quien la pidió: editable y reenviable'),
  }
}

/** El solicitante corrige y REENVÍA una devuelta (historial encadenado).
 *  Quien reenvía pasa a ser el solicitante (el guard de "nadie solicita y
 *  gira" se evalúa contra ÉL). */
export function patchReenviarSolicitudAnticipo(
  a: AsignacionContratista,
  datos: { monto_propuesto: number; motivo: string; soporte_url: string; soporte_nombre?: string },
  uid: string,
  fecha: Timestamp,
  porNombre?: string,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion } | null {
  if (!(datos.monto_propuesto > 0) || !datos.motivo.trim() || !datos.soporte_url) return null
  const i = solicitudAnticipoVivaDe(a)
  const s = solicitudesAnticipoDe(a)[i]
  if (!s || s.estado !== 'devuelta') return null
  const lista = [...solicitudesAnticipoDe(a)]
  lista[i] = {
    ...s, estado: 'solicitada',
    monto_propuesto: datos.monto_propuesto,
    motivo: datos.motivo.trim(),
    soporte_contratista_url: datos.soporte_url,
    ...(datos.soporte_nombre ? { soporte_contratista_nombre: datos.soporte_nombre } : {}),
    solicitado_por: uid,
    ...(porNombre?.trim() ? { por_nombre: porNombre.trim() } : {}),
    fecha_solicitud: fecha,
  }
  return {
    sub: { solicitudes_anticipo: lista, fecha_actualizacion: fecha },
    entradaHistorial: entrada(a.estado, a.estado, uid, fecha,
      `Solicitud de anticipo REENVIADA — ${datos.monto_propuesto} · Motivo: ${datos.motivo.trim()}` +
      ` · responde a la devolución: ${s.devolucion?.motivo ?? '—'}`),
  }
}

/** PASO 2 — Gerencia GIRA desde la solicitud: registra la fecha REAL y el
 *  COMPROBANTE de la transferencia por la maquinaria de la Parte C
 *  (patchGirarAnticipoAdicional: C1b, suma, aviso sobre-acordado) y marca la
 *  solicitud `girada` con el puntero al giro — UN solo write.
 *  "Nadie solicita y gira": rehúsa si quien gira ES el solicitante (cubre
 *  también a admin, que está en los dos lados por respaldo). El monto girado
 *  puede diferir del propuesto (gira lo que giró tesorería); si difiere,
 *  queda dicho en el historial con las dos cifras. */
export function patchGirarDesdeSolicitud(
  a: AsignacionContratista,
  giro: AnticipoGirado,
  uid: string,
  fecha: Timestamp,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; numero: number; suma: number; sobreAcordado: boolean } | null {
  const i = solicitudAnticipoVivaDe(a)
  const s = solicitudesAnticipoDe(a)[i]
  if (!s || s.estado !== 'solicitada') return null
  if (uid === s.solicitado_por) return null          // nadie solicita Y gira
  const r = patchGirarAnticipoAdicional(a, { ...giro, motivo: giro.motivo?.trim() || s.motivo }, uid, fecha)
  if (!r) return null
  const lista = [...solicitudesAnticipoDe(a)]
  lista[i] = {
    ...s, estado: 'girada', giro_indice: r.numero - 1,
    girada: { fecha, por: uid, ...(giro.por_nombre ? { por_nombre: giro.por_nombre } : {}) },
  }
  const difiere = giro.valor !== s.monto_propuesto
  return {
    ...r,
    sub: { ...r.sub, solicitudes_anticipo: lista },
    entradaHistorial: { ...r.entradaHistorial,
      motivo: r.entradaHistorial.motivo +
        ` · desde la SOLICITUD de ${s.por_nombre ?? s.solicitado_por}` +
        (difiere ? ` — propuesto ${s.monto_propuesto}, girado ${giro.valor} (lo giró tesorería)` : '') },
  }
}

/** Corrección de ANTICIPO GIRADO (bloque 28-sep — la pieza que faltaba: el
 *  giro registrado era hecho consumado sin vía de corrección, y un giro
 *  FALSO contaminaba el incurrido del cierre anticipado). Paridad con
 *  "Corregir compra" de C3: dinero real con error no queda inarreglable.
 *  - corregir: nuevo valor > 0, conserva fecha/registrado_por originales.
 *  - anular: retira el objeto `anticipo` → la asignación REVIERTE a
 *    preliquidacion_aprobada. BORDE RESUELTO (lean de Giovanny ratificado):
 *    si el proyecto ya está en ejecución se PERMITE con aviso explícito en
 *    la UI — la ejecución ocurrida es un hecho y el gate de "≥1 anticipo"
 *    era para ENTRAR (gateEjecucion solo se consulta en la transición);
 *    bloquear la corrección de un dato financiero falso por una puerta ya
 *    cruzada sería peor.
 *  Solo sobre estado anticipo_girado (jamás liquidada/cancelada — ahí el
 *  giro ya se concilió o ya quedó congelado como incurrido). */
export function patchCorregirAnticipo(
  a: AsignacionContratista,
  datos: { valor?: number; anular?: boolean; indice?: number },
  motivo: string,
  uid: string,
  fecha: Timestamp,
  porNombre?: string,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; anula: boolean; sobreAcordado: boolean } | null {
  const pre = a.preliquidacion
  if (a.estado !== 'anticipo_girado' || !pre || !motivo.trim()) return null
  const giros = girosDe(pre)
  const vivos = giros.map((g, i) => (g.anulado ? -1 : i)).filter(i => i >= 0)
  if (vivos.length === 0) return null
  // Con UN solo giro vivo el índice es implícito (compat con la UI de siempre);
  // con varios, la UI lo elige — corregir "el anticipo" a secas ya no existe.
  const idx = datos.indice ?? (vivos.length === 1 ? vivos[0] : undefined)
  if (idx == null || !giros[idx] || giros[idx].anulado) return null
  const viejo = giros[idx].valor
  const { anticipo: _legacy, ...sinLegacy } = pre
  const quien = porNombre?.trim() ? { por_nombre: porNombre.trim() } : {}

  if (datos.anular) {
    // Anulación SOFT (28-oct — antes se RETIRABA el objeto; la lista no borra:
    // marcador `anulado`, el giro queda como hecho registrado fuera de la suma).
    const girosN = giros.map((g, i) => i === idx
      ? { ...g, anulado: { fecha, por: uid, ...quien, motivo: motivo.trim() } } : g)
    const quedanVivos = girosN.some(g => !g.anulado)
    const suma = girosN.filter(g => !g.anulado).reduce((s, g) => s + (g.valor || 0), 0)
    return {
      sub: {
        ...(quedanVivos ? {} : { estado: 'preliquidacion_aprobada' as EstadoAsignacion }),
        preliquidacion: { ...sinLegacy, giros: girosN },
        fecha_actualizacion: fecha,
      },
      anula: true,
      sobreAcordado: false,
      entradaHistorial: entrada('anticipo_girado', quedanVivos ? 'anticipo_girado' : 'preliquidacion_aprobada', uid, fecha,
        `ANULACIÓN de anticipo — giro ${idx + 1}: ${viejo} → $0 (el giro registrado no ocurrió) · Motivo: ${motivo.trim()}` +
        (quedanVivos ? ` · Σ girado vigente ${suma}` : ' · sin giros vivos: la asignación revierte a preliquidación aprobada')),
    }
  }
  if (!(datos.valor != null && datos.valor > 0) || datos.valor === viejo) return null
  // Corrección con traza SOLO-CRECER (C3): el valor cambia y la corrección se
  // APPENDEA al giro — visible en la ficha y en el PDF del contratista.
  const girosN = giros.map((g, i) => i === idx
    ? {
        ...g, valor: datos.valor!,
        correcciones: [...(g.correcciones ?? []), {
          fecha, por: uid, ...quien, valor_anterior: viejo, valor_nuevo: datos.valor!, motivo: motivo.trim(),
        }],
      }
    : g)
  const suma = girosN.filter(g => !g.anulado).reduce((s, g) => s + (g.valor || 0), 0)
  const sobreAcordado = giroSobreAcordado(acordadoDe(pre), suma)
  return {
    sub: {
      preliquidacion: { ...sinLegacy, giros: girosN },
      fecha_actualizacion: fecha,
    },
    anula: false,
    sobreAcordado,
    entradaHistorial: entrada('anticipo_girado', 'anticipo_girado', uid, fecha,
      `Corrección de anticipo — giro ${idx + 1}: ${viejo} → ${datos.valor} · Σ girado ${suma} · Motivo: ${motivo.trim()}` +
      (sobreAcordado ? textoSobreAcordado(suma, acordadoDe(pre)) : '')),
  }
}

/** Corrección (Bloque 4 / Hotfix B, POR asignación):
 *  - asignación aprobada/girada y proyecto AÚN NO en ejecución → REVIERTE a
 *    definida (retira la aprobación del dato vivo; con giro previo, la
 *    re-aprobación vuelve directo a girado — eso lo maneja aprobar+girar).
 *  - proyecto en tramo de ejecución → AJUSTE trazable (flag pendiente de
 *    liquidación, sin re-aprobación, sin frenar).
 *  También RESUELVE la señal de alcance si estaba puesta (corregir ES revisar). */
export function patchCorregirPreliquidacion(
  a: AsignacionContratista,
  proyectoEnEjecucion: boolean,
  /** 02-dic — con `modalidad_factura` + `componentes` el valor SALE del
   *  desglose (base antes de IVA) y `valor_contratista` se ignora; sin ellos
   *  (camino previo) se corrige el valor único: válido en históricos y en
   *  sin_iva declarado, RECHAZADO (null) si la preliquidación declara IVA/AIU
   *  — cambiar la base sin su desglose lo dejaría divergente. */
  datos: { valor_contratista?: number; anticipo_pct: number; modalidad_factura?: ModalidadFactura; componentes?: ComponentesFactura },
  motivo: string,
  uid: string,
  fecha: Timestamp,
  /** Parte E: con el contexto, el margen se calcula sobre el CD VIVO de sus
   *  átomos; sin él, sobre el valor_alcance congelado (retrocompatible). */
  alcance?: ContextoAlcance,
  /** 13-nov (caso 058): el que corrige por debajo de lo girado o sobre el
   *  umbral de implausibilidad marcó el checkbox CON LAS CIFRAS — la
   *  constancia guarda los números, no solo que se marcó (criterio del
   *  sobre-giro y del margen negativo). */
  confirmadoConCifras?: boolean,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; revierte: boolean; ajuste: boolean; resuelveSenal: boolean; margen: MargenEnVivo } | null {
  const pre = a.preliquidacion
  if (!pre || !motivo.trim()) return null
  // 13-nov (caso 058): cero NUNCA — misma exigencia que definir
  // (patchDefinirPreliquidacion). Un costo de cero con anticipo girado no
  // tiene razón posible; la palanca rota lo escribió una vez y no vuelve.
  if (a.estado === 'liquidada' || a.estado === 'cancelada') return null
  const res = resolverFacturaCorreccion(pre, datos)
  if (!res) return null
  const { valor: valorNuevo, factura } = res
  if (!(valorNuevo > 0)) return null
  const preNuevaFactura = { valor_contratista: valorNuevo, ...(factura ?? { modalidad_factura: pre.modalidad_factura, desglose_factura: pre.desglose_factura }) }
  const cambiaFactura = cambioFactura(pre, preNuevaFactura)
  const sinCambio = pre.valor_contratista === valorNuevo && pre.anticipo_pct === datos.anticipo_pct && !cambiaFactura
  if (sinCambio) return null
  const margen = margenEnVivoDe(
    alcance ? valorAlcanceDe(a.atomos, alcance, a.atomos_nivel) : pre.valor_alcance,
    valorNuevo + (a.modalidad === 'solo_mano_obra' ? (a.valor_materiales ?? 0) : 0))
  const girado = hayAnticipoGirado(pre) ? anticipoTotalDe(pre) : 0
  // Lo RECONOCIDO tras la corrección (total con IVA) — contra él se mide el
  // "por debajo de lo girado" (en sin_iva es el mismo valor de siempre).
  const reconocidoNuevo = totalConIvaDe(preNuevaFactura) ?? valorNuevo
  const trazaAntes = trazaFacturaDe(pre)
  const trazaDespues = trazaFacturaDe(preNuevaFactura)
  const aviso = factura ? avisoIvaDe(factura.modalidad_factura, factura.desglose_factura) : null
  const revierte = !proyectoEnEjecucion && (a.estado === 'preliquidacion_aprobada' || a.estado === 'anticipo_girado')
  const ajuste = proyectoEnEjecucion
  const { aprobada_por: _ap, fecha_aprobacion: _fa, ...base } = pre
  const nueva: PreliquidacionAsignacion = revierte
    ? { ...base, valor_contratista: valorNuevo, anticipo_pct: datos.anticipo_pct, ...(factura ?? {}) }
    : {
        ...pre, valor_contratista: valorNuevo, anticipo_pct: datos.anticipo_pct, ...(factura ?? {}),
        ...(ajuste ? { ajuste_pendiente_liquidacion: true } : {}),
      }
  const estadoNuevo: EstadoAsignacion = revierte ? 'preliquidacion_definida' : a.estado
  const sub: Partial<AsignacionContratista> = {
    estado: estadoNuevo, preliquidacion: nueva, fecha_actualizacion: fecha,
  }
  return {
    sub, revierte, ajuste, margen,
    // corregir ES revisar: si había señal de alcance, el caller la borra
    // (deleteField) en el mismo write — indicado por este flag.
    resuelveSenal: !!a.alcance_desactualizado,
    entradaHistorial: { ...entrada(a.estado, estadoNuevo, uid, fecha,
      `Corrección de preliquidación — ${pre.valor_contratista} → ${valorNuevo} · Motivo: ${motivo.trim()}` +
      // 02-dic: el desglose de factura ANTES y DESPUÉS, dicho y estructurado.
      (cambiaFactura ? ` · factura: ${textoFactura(trazaAntes)} → ${textoFactura(trazaDespues)}` : '') +
      (aviso ? textoAvisoIva(aviso) : '') +
      (revierte ? ' · REVIERTE la aprobación: requiere re-aprobación' : '') +
      (ajuste ? ' · AJUSTE en ejecución — pendiente de reconocer en la liquidación' : '') +
      (a.alcance_desactualizado ? ' · resuelve la señal de alcance desactualizado' : '') +
      constanciaMargen(margen) +
      // 13-nov: las CIFRAS del caso con girado encima — por debajo de lo
      // girado se dice con los dos números, y la confirmación consciente
      // queda con los números que el que corrigió tuvo a la vista.
      (girado > 0 && reconocidoNuevo < girado
        ? ` · ⚠ queda POR DEBAJO de lo girado — Σ girado ${girado} sobre valor ${reconocidoNuevo}` : '') +
      (confirmadoConCifras
        ? ` · CONFIRMADO con las cifras a la vista (valor ${reconocidoNuevo} · Σ girado ${girado}` +
          (margen.margen_pct != null ? ` · margen ${Math.round(margen.margen_pct * 10) / 10} %` : '') + ')'
        : '')),
      ...(cambiaFactura || pre.valor_contratista !== valorNuevo
        ? { desglose_antes: trazaAntes, desglose_despues: trazaDespues } : {}),
    },
  }
}

/** Resuelve el valor y el bloque de factura de una CORRECCIÓN (02-dic).
 *  null = la corrección no es válida (desglose incompleto, o valor único
 *  sobre una preliquidación que declara IVA/AIU). `factura` undefined = el
 *  registro conserva su forma (histórico sin modalidad sigue sin ella). */
export function resolverFacturaCorreccion(
  pre: Pick<PreliquidacionAsignacion, 'valor_contratista' | 'modalidad_factura' | 'desglose_factura'>,
  datos: { valor_contratista?: number; modalidad_factura?: ModalidadFactura; componentes?: ComponentesFactura },
): { valor: number; factura?: { modalidad_factura: ModalidadFactura; desglose_factura: DesgloseFactura } } | null {
  if (datos.modalidad_factura || datos.componentes) {
    const f = construirFactura(datos.modalidad_factura, datos.componentes)
    if (!f) return null
    return { valor: f.valor_contratista, factura: { modalidad_factura: f.modalidad_factura, desglose_factura: f.desglose_factura } }
  }
  const valor = datos.valor_contratista
  if (valor === undefined) return null
  if (!pre.modalidad_factura) return { valor }
  if (pre.modalidad_factura !== 'sin_iva')
    return valor === pre.valor_contratista ? { valor } : null
  const f = construirFactura('sin_iva', { valor_base: valor })
  return f ? { valor, factura: { modalidad_factura: f.modalidad_factura, desglose_factura: f.desglose_factura } } : null
}

/** LIQUIDAR la asignación (B3b por-asignación — el camino que NUNCA ha corrido
 *  en prod: 0 liquidaciones en 44 proyectos; este builder + su E2E son la
 *  única validación antes de mover dinero real).
 *  Gates duros:
 *   - gate SST al día (parámetro — validado además por la regla)
 *   - origen del PROYECTO: pagado_cliente (normal) o facturado (ANTICIPADA con
 *     justificación + constancia) — cualquier otro, null
 *   - estado de la asignación: anticipo_girado, o cancelada CON incurrido > 0
 *     (cierre anticipado → es_cancelacion, mano de obra = lo incurrido). */
export function patchLiquidarAsignacion(
  a: AsignacionContratista,
  proyectoEstado: EstadoProyecto | 'pagado_cliente' | 'facturado',
  datos: {
    retenciones: RetencionLiquidacion[]
    observaciones?: string
    justificacion_anticipada?: string
    acuerdo_con?: string
    acuerdo_fecha?: Timestamp
  },
  gateSstAlDia: boolean,
  uid: string,
  fecha: Timestamp,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; liquidacion: LiquidacionAsignacion } | null {
  if (!gateSstAlDia) return null
  const anticipada = proyectoEstado === 'facturado'
  if (proyectoEstado !== 'pagado_cliente' && proyectoEstado !== 'facturado') return null
  if (anticipada && !(datos.justificacion_anticipada?.trim() && datos.acuerdo_con?.trim() && datos.acuerdo_fecha)) return null
  const esCancelacion = a.estado === 'cancelada'
  if (esCancelacion && !((a.cancelacion?.incurrido.total ?? 0) > 0)) return null
  if (!esCancelacion && a.estado !== 'anticipo_girado') return null
  const pre = a.preliquidacion
  if (!pre) return null

  // Cierre anticipado: se concilia lo INCURRIDO, no el pactado completo.
  // 02-dic: lo RECONOCIDO por la mano de obra es el TOTAL CON IVA del
  // desglose (en sin_iva/históricos = valor_contratista, idéntico a antes).
  // Sin desglose derivable (doc malformado) NO se liquida: jamás un número
  // inventado en un documento de pago.
  const reconocido = esCancelacion ? (a.cancelacion?.incurrido.anticipo ?? 0) : totalConIvaDe(pre)
  if (reconocido === null) return null
  const manoObra = reconocido
  const compras = a.compras_reembolsos ?? []
  const diferencia = totalComprasReembolsos(compras)
  const totalFinal = manoObra + diferencia
  // 28-oct: el anticipo descontado es la SUMA de giros vivos (anticipos
  // múltiples) — con uno solo es el mismo número de siempre.
  const anticipoGirado = hayAnticipoGirado(pre) ? anticipoTotalDe(pre) : (esCancelacion ? 0 : (anticipoValorDe(pre) ?? 0))
  const retenciones = datos.retenciones ?? []
  const totalRet = retenciones.reduce((s, r) => s + (r.valor || 0), 0)
  const saldoFinal = totalFinal - anticipoGirado - totalRet
  const ajustes = pre.ajuste_pendiente_liquidacion
    ? (a.historial ?? []).map(h => h.motivo ?? '').filter(m => m.includes('AJUSTE en ejecución'))
    : []
  const liquidacion: LiquidacionAsignacion = {
    ...(anticipada ? {
      liquidacion_anticipada: true,
      justificacion_anticipada: datos.justificacion_anticipada!.trim(),
      acuerdo_con: datos.acuerdo_con!.trim(),
      acuerdo_fecha: datos.acuerdo_fecha!,
    } : {}),
    ...(esCancelacion ? { es_cancelacion: true } : {}),
    mano_obra: manoObra,
    compras_reembolsos: compras,
    ajustes_reconocidos: ajustes,
    retenciones,
    total_final: totalFinal,
    diferencia,
    es_igual: diferencia === 0 && !pre.ajuste_pendiente_liquidacion && !esCancelacion,
    anticipo_girado: anticipoGirado,
    saldo_final: saldoFinal,
    liquidada_por: uid,
    fecha,
    ...(datos.observaciones?.trim() ? { observaciones: datos.observaciones.trim() } : {}),
  }
  const { ajuste_pendiente_liquidacion: _flag, ...preReconciliada } = pre
  return {
    sub: {
      estado: 'liquidada', liquidacion, preliquidacion: preReconciliada, fecha_actualizacion: fecha,
    },
    liquidacion,
    entradaHistorial: entrada(a.estado, 'liquidada', uid, fecha,
      (anticipada ? 'Liquidación ANTICIPADA — ' : esCancelacion ? 'Liquidación de asignación CANCELADA — ' : 'Liquidación — ') +
      `mano de obra ${manoObra} + reembolsos ${diferencia} = ${totalFinal} · anticipo ${anticipoGirado}` +
      (totalRet ? ` · retenciones ${totalRet}` : '') + ` · SALDO ${saldoFinal} · gate SST al día`),
  }
}

/** EVALUAR CONTRATISTA (21-sep — 3a fuera de P2-3): evidencia ISO de
 *  reevaluación de proveedores POR CONTRATISTA. Solo asignaciones no
 *  canceladas de tipo contratista (directas = NEG, no es proveedor que se
 *  reevalúe a sí mismo — ratificado por Giovanny); una sola vez, como el
 *  campo singular de siempre (corrección = decisión aparte). */
export function patchEvaluarContratista(
  a: AsignacionContratista,
  puntajes: Partial<Record<CriterioEvaluacion, number>>,
  comentario: string | undefined,
  uid: string,
  fecha: Timestamp,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; evaluacion: EvaluacionContratista } | null {
  if (a.estado === 'cancelada') return null
  if (tipoDe(a) === 'administracion_directa') return null
  if (a.evaluacion_contratista) return null
  if (!CRITERIOS_EVALUACION.every(c => esPuntajeValido(puntajes[c.key]))) return null
  const criterios = Object.fromEntries(
    CRITERIOS_EVALUACION.map(c => [c.key, puntajes[c.key]!])) as Record<CriterioEvaluacion, number>
  const evaluacion: EvaluacionContratista = {
    criterios,
    promedio: promedioEvaluacion(criterios),
    ...(comentario?.trim() ? { comentario: comentario.trim() } : {}),
    evaluado_por: uid,
    fecha,
  }
  return {
    sub: { evaluacion_contratista: evaluacion, fecha_actualizacion: fecha },
    evaluacion,
    entradaHistorial: entrada(a.estado, a.estado, uid, fecha,
      `Contratista evaluado — promedio ${evaluacion.promedio}/5 (reevaluación de proveedores)`),
  }
}

// ── RESTAURACIÓN del campo singular del padre (21-sep — 3b/3c) ──────────────
//
// ⚠ RESTAURACIÓN DELIBERADA, NO DISEÑO FINAL. P2-2 dejó de escribir
// `proyecto.asignacion` y tres consumidores quedaron a ciegas (obra espejo
// sin contratista_id → la CF no asigna técnico; proyección SST sin nombre;
// PDFs de bandeja). Se restaura el comportamiento pre-P2-2: el singular es
// el PRIMER contratista efectivo — con VARIOS contratistas, obra/técnico/
// proyección siguen viendo UNO solo (limitación conocida; el modelo
// multi-contratista lo decide P2-3 con la sesión SST).

/** El singular apunta a la primera asignación NO histórica NO cancelada por
 *  fecha de creación (las históricas son hechos pasados, no ejecutores;
 *  una directa SÍ califica — es quien ejecuta la obra). */
export function elegirSingular(
  asigs: AsignacionContratista[], excluirId?: string,
): AsignacionContratista | null {
  const elegibles = asigs
    .filter(a => a.id !== excluirId && !a.registro_historico && a.estado !== 'cancelada')
    .sort((x, y) => x.fecha_creacion.toMillis() - y.fecha_creacion.toMillis())
  return elegibles[0] ?? null
}

/** Snapshot singular del padre desde el sub-doc (mismo shape de F2.1.b). */
export function construirSingularDesde(a: AsignacionContratista): AsignacionProyecto {
  return {
    contratista_id: a.contratista_id,
    contratista_nombre: a.contratista_nombre,
    ...(a.contratista_documento ? { contratista_documento: a.contratista_documento } : {}),
    habilitacion_snapshot: a.habilitacion_snapshot,
    asignado_por: a.asignado_por,
    fecha: a.fecha,
  }
}

/** REEMBOLSO CON DUEÑO (17-sep — hallazgo #2 del barrido post-P2-2): el
 *  contratista compró y NEG le reconoce — la línea pertenece a ESTA
 *  asignación y se paga en SU liquidación (el formulario viejo escribía al
 *  padre, donde ni el indicador ni la liquidación por asignación leen).
 *  Solo asignaciones vivas de tipo contratista: liquidada = conciliación
 *  cerrada; cancelada = lo incurrido quedó congelado en la cancelación;
 *  directa = no hay pago a tercero que reconocer. */
export function patchAgregarReembolso(
  a: AsignacionContratista, compra: CompraReembolso,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion } | null {
  if (a.estado === 'liquidada' || a.estado === 'cancelada') return null
  if (tipoDe(a) === 'administracion_directa') return null
  if (!compra.concepto.trim() || !(compra.valor > 0)) return null
  return {
    sub: {
      compras_reembolsos: [...(a.compras_reembolsos ?? []), compra],
      fecha_actualizacion: compra.fecha,
    },
    entradaHistorial: entrada(a.estado, a.estado, compra.registrado_por, compra.fecha,
      `Compra/reembolso del contratista — ${compra.concepto.trim()}: ${compra.valor}`
      + ' (con dueño: se reconoce en la liquidación de ESTA asignación)'),
  }
}

/** CANCELAR — el cierre anticipado como caso general con valores en cero:
 *  registra lo incurrido y libera los átomos. Con incurrido 0 → terminal;
 *  con incurrido > 0 → queda esperando su liquidación (cancelada→liquidada). */
export function patchCancelarAsignacion(
  a: AsignacionContratista, motivo: string, uid: string, fecha: Timestamp,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; incurrido: CancelacionAsignacion['incurrido'] } | null {
  if (!motivo.trim()) return null
  if (a.estado === 'liquidada' || a.estado === 'cancelada') return null
  const anticipo = anticipoTotalDe(a.preliquidacion)   // 28-oct: Σ giros vivos
  const reembolsos = totalComprasReembolsos(a.compras_reembolsos)
  const incurrido = { anticipo, reembolsos, total: anticipo + reembolsos }
  return {
    sub: {
      estado: 'cancelada',
      cancelacion: { fecha, por: uid, motivo: motivo.trim(), incurrido },
      fecha_actualizacion: fecha,
    },
    incurrido,
    entradaHistorial: entrada(a.estado, 'cancelada', uid, fecha,
      `Asignación cancelada — ${motivo.trim()} · incurrido: anticipo ${anticipo} + reembolsos ${reembolsos} = ${incurrido.total}` +
      (incurrido.total > 0 ? ' · QUEDA PENDIENTE DE LIQUIDAR lo incurrido' : ' · sin plata afuera (terminal)')),
  }
}

/** Ajustar los átomos de una asignación viva (caso Megacenter: recortar a
 *  Héctor; caso Triara: PARTIR un grupo vivo quitando ítems para liberarlos
 *  a un segundo contratista). Valida el invariante contra las demás vivas.
 *
 *  CONDICIÓN (29-sep, caso de aceptación de Giovanny): con preliquidación
 *  presente, el VALOR ACORDADO se revisa EN EL MISMO ACTO — `valorConfirmado`
 *  es OBLIGATORIO (null sin él). No se recalcula automático (el precio es
 *  negociado, no proporcional al alcance): el humano confirma el vigente o
 *  teclea el nuevo, con traza viejo → confirmado en el historial. Como el
 *  valor se revisa aquí, la señal NO se pone — al contrario: si había una
 *  señal viva, este acto la RESUELVE (corregir ES revisar). La máquina del
 *  Hotfix B aplica al par (alcance, valor):
 *   - pre-ejecución y estaba aprobada/girada → REVIERTE a definida (retira
 *     la aprobación del dato vivo; el giro se conserva como hecho).
 *   - en ejecución → conserva aprobación y marca ajuste_pendiente_liquidacion
 *     (la reconciliación es de la liquidación — jamás frena el avance). */
export function patchAjustarAtomos(
  a: AsignacionContratista,
  atomosNuevos: string[],
  alcance: ContextoAlcance,
  demas: AsignacionContratista[],
  motivo: string,
  uid: string,
  fecha: Timestamp,
  valorConfirmado?: number,
  proyectoEnEjecucion?: boolean,
): { sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion; revierte: boolean; resuelveSenal: boolean; sobreGiro: boolean; margen?: MargenEnVivo; margen_anterior?: MargenEnVivo } | null {
  if (!motivo.trim()) return null
  if (a.estado === 'liquidada' || a.estado === 'cancelada') return null
  if (atomosNuevos.length === 0) return null
  // Mismo universo del builder de alta: existen + no tomados por otras vivas
  // (bloque átomo-ítem: el ajuste sobre un proyecto con ítems escribe claves
  // y ELEVA la asignación a nivel 'item' aunque naciera de grupo).
  const v = validarAtomos(atomosNuevos, alcance, demas.filter(x => x.id !== a.id))
  const viejos = new Set(a.atomos)
  const nuevos = new Set(atomosNuevos)
  const afectados = [
    ...a.atomos.filter(at => !nuevos.has(at)),
    ...atomosNuevos.filter(at => !viejos.has(at)),
  ]
  if (afectados.length === 0) return null
  // Huérfanos que este ajuste SUELTA (claves de una versión anterior que ya
  // no existen en el vigente) — constancia explícita, patrón corte de obra.
  const huerfanosPrevios = new Set(atomosHuerfanosDe(a, alcance))
  const huerfanosSoltados = a.atomos.filter(at => huerfanosPrevios.has(at) && !nuevos.has(at))

  const pre = a.preliquidacion
  if (pre && !(valorConfirmado != null && valorConfirmado > 0)) return null
  // 02-dic: con desglose IVA/AIU declarado, el valor solo se CONFIRMA igual
  // aquí — cambiarlo exige "Corregir preliquidación" con su desglose (si no,
  // la base y su factura divergirían). sin_iva declarado: el valor único
  // arrastra su desglose.
  const facturaAjuste = pre ? resolverFacturaCorreccion(pre, { valor_contratista: valorConfirmado! }) : null
  if (pre && !facturaAjuste) return null
  const valorViejo = pre?.valor_contratista
  const estabaAprobada = !!pre?.aprobada_por
  const revierte = !!pre && estabaAprobada && !proyectoEnEjecucion
  const ajusteEnEjecucion = !!pre && !!proyectoEnEjecucion
  // Guarda (29-sep): valor confirmado por DEBAJO del anticipo ya girado —
  // el giro pasa a SOBREPAGO a recuperar del contratista. NO bloquea (puede
  // ser legítimo y resolverse en la liquidación) pero queda DICHO en el
  // momento y en el historial — no como descubrimiento tres meses después.
  const girado = anticipoTotalDe(pre)   // 28-oct: contra la SUMA de giros vivos
  // 02-dic: contra lo RECONOCIDO (total con IVA; en sin_iva = el valor).
  const reconocidoAjuste = pre
    ? (totalConIvaDe({ ...pre, valor_contratista: valorConfirmado!, ...(facturaAjuste?.factura ?? {}) }) ?? valorConfirmado!)
    : 0
  const sobreGiro = !!pre && girado > 0 && reconocidoAjuste < girado
  // Margen en vivo también AQUÍ (30-oct): el ajuste es justo donde cambia la
  // VENTA — al soltar ítems baja lo que este contratista cubre, y el valor se
  // confirmaba sin mostrar contra qué. Anterior al lado del nuevo.
  const materialesNeg = a.modalidad === 'solo_mano_obra' ? (a.valor_materiales ?? 0) : 0
  const margen_anterior = pre
    ? margenEnVivoDe(valorAlcanceDe(a.atomos, alcance, a.atomos_nivel), pre.valor_contratista + materialesNeg)
    : undefined
  const margen = pre
    ? margenEnVivoDe(valorAlcanceDe(atomosNuevos, alcance, v.nivel), valorConfirmado! + materialesNeg)
    : undefined

  let preNueva: PreliquidacionAsignacion | undefined
  if (pre) {
    const { aprobada_por: _ap, fecha_aprobacion: _fa, ...base } = pre
    preNueva = {
      ...(revierte ? base : pre),
      valor_alcance: valorAlcanceDe(atomosNuevos, alcance, v.nivel),
      base_margen: 'cd_atomos' as BaseMargenAsignacion,
      valor_contratista: valorConfirmado!,
      ...(facturaAjuste?.factura ?? {}),
      ...(ajusteEnEjecucion && estabaAprobada ? { ajuste_pendiente_liquidacion: true } : {}),
    }
  }
  const sub: Partial<AsignacionContratista> = {
    atomos: [...atomosNuevos], fecha_actualizacion: fecha,
    ...(v.nivel ? { atomos_nivel: v.nivel, atomos_grupos: v.grupos } : {}),
    ...(preNueva ? { preliquidacion: preNueva } : {}),
    ...(revierte ? { estado: 'preliquidacion_definida' as EstadoAsignacion } : {}),
  }
  return {
    sub,
    revierte,
    resuelveSenal: !!a.alcance_desactualizado,
    sobreGiro,
    ...(margen ? { margen } : {}),
    ...(margen_anterior ? { margen_anterior } : {}),
    entradaHistorial: entrada(a.estado, revierte ? 'preliquidacion_definida' : a.estado, uid, fecha,
      `Actividades asignadas ajustadas — quedan: ${v.etiquetas.join(' · ')} · Motivo: ${motivo.trim()}` +
      (huerfanosSoltados.length > 0 ? ` · SUELTA ${huerfanosSoltados.length} actividad(es) de una versión ANTERIOR del alcance que ya no existen en el vigente (cambio de alcance — se listaron aparte en el ajuste)` : '') +
      (pre ? ` · valor contratista ${valorViejo} → ${valorConfirmado} (${valorViejo === valorConfirmado ? 'CONFIRMADO igual' : 'CAMBIADO'})` : '') +
      (sobreGiro ? ` · ⚠ SOBRE-GIRO: el anticipo girado (${girado}) supera el valor confirmado (${valorConfirmado}) — sobrepago a recuperar del contratista, reconciliar en la liquidación` : '') +
      (revierte ? ' · REVIERTE la aprobación: requiere re-aprobación de Gerencia' : '') +
      (ajusteEnEjecucion && estabaAprobada ? ' · AJUSTE en ejecución — pendiente de reconocer en la liquidación' : '') +
      (a.alcance_desactualizado ? ' · resuelve la señal de alcance desactualizado' : '') +
      (margen ? constanciaMargen(margen, margen_anterior) : '')),
  }
}

// ── Cola de señales de alcance (29-sep — el hallazgo del censo) ─────────────
//
// La señal funcionaba y nadie la miraba: 3 vivas, 2 en facturados. La cola
// vive donde vive quien resuelve: operativas en la bandeja de Proyectos
// (gestores: ajustar o confirmar), facturadas en Gestión Administrativa +
// TAREA con responsable y fecha (agregado 1 de Giovanny: un hallazgo sin
// responsable y sin fecha no es un control).

/** Umbral de antigüedad de una señal — SUPUESTO NOMBRADO, SIN CALIBRAR (no
 *  hay distribución todavía): una señal es un desfase de plata ACTIVO y no
 *  puede esperar el ciclo mensual del acta. Ajustable con el uso real. */
export const UMBRAL_SENAL_ALCANCE_DIAS = 15

export const diasSenal = (fecha: Timestamp, ahora: Date = new Date()): number =>
  Math.floor((ahora.getTime() - fecha.toMillis()) / 86_400_000)

/** Split de la cola por TRAMO (condición 3: no son la misma cosa operativa):
 *  operativas (pre-facturado — se ajusta o se confirma hacia adelante) vs
 *  facturadas (solo un número histórico que corregir, con acto propio).
 *  Trabaja sobre el CONTADOR denormalizado del resumen (una query); el
 *  detalle por asignación se carga lazy solo para los señalados. */
export function separarSenales<T extends Pick<Proyecto, 'estado'> & { resumen_asignaciones?: ResumenAsignaciones }>(
  proyectos: T[],
): { operativas: T[]; facturadas: T[] } {
  const conSenal = proyectos.filter(p => (p.resumen_asignaciones?.alcance_desactualizado ?? 0) > 0)
  const corte = ESTADOS_PROYECTO_RIEL.indexOf('facturado')
  return {
    operativas: conSenal.filter(p => {
      const i = ESTADOS_PROYECTO_RIEL.indexOf(p.estado)
      return i >= 0 && i < corte
    }),
    facturadas: conSenal.filter(p => ESTADOS_PROYECTO_RIEL.indexOf(p.estado) >= corte),
  }
}

/** Confirmar la preliquidación sin cambios tras una señal (limpia el flag).
 *  Agregado 2 (29-sep): el cierre CONGELA EL MONTO del desfase descartado —
 *  un "sin cambio" que descartó $2.300.000 y uno que descartó $12.000 no
 *  pueden quedar idénticos en el historial. Evidencia auditable sin
 *  fricción: cualquier gestor cierra, pero queda DE CUÁNTO era. */
export function patchResolverSenal(
  a: AsignacionContratista,
  ctx: ContextoAlcance,
  ventaVigente: number,
  motivo: string, uid: string, fecha: Timestamp,
): { entradaHistorial: EntradaHistorialAsignacion; desfase: number | null } | null {
  if (!a.alcance_desactualizado || !motivo.trim()) return null
  const registrado = a.preliquidacion?.valor_alcance
  let desfase: number | null = null
  let detalle = ''
  if (registrado != null) {
    const vigente = baseMargenDe(a) === 'venta_total_legacy'
      ? ventaVigente
      : valorAlcanceDe(a.atomos, ctx, a.atomos_nivel)
    desfase = registrado - vigente
    detalle = ` · desfase DESCARTADO: ${Math.abs(Math.round(desfase))} (valor_alcance registrado ${Math.round(registrado)} vs vigente ${Math.round(vigente)})`
  }
  return {
    desfase,
    entradaHistorial: entrada(a.estado, a.estado, uid, fecha,
      `Preliquidación CONFIRMADA sin cambios tras la señal de alcance (v${a.alcance_desactualizado.version}) — ${motivo.trim()}${detalle}`),
  }
}

// ── Síntesis legacy (lectura dual + migración: UNA implementación) ───────────

/** Tabla de estado económico legacy POR PIEZAS (no por estado del proyecto —
 *  el censo mostró 33 anticipos repartidos por todos los estados avanzados). */
export function estadoAsignacionLegacyDe(p: Pick<Proyecto, 'preliquidacion' | 'liquidacion'>): EstadoAsignacion {
  if (p.liquidacion) return 'liquidada'
  const pre = p.preliquidacion
  if (!pre) return 'asignada'
  if (hayAnticipoGirado(pre)) return 'anticipo_girado'
  if (pre.aprobada_por) return 'preliquidacion_aprobada'
  return 'preliquidacion_definida'
}

/**
 * Sintetiza la asignación legacy desde los campos del padre — la MISMA
 * implementación sirve a la lectura dual (en memoria), a la migración lazy y
 * a la masiva. Átomos = TODOS los grupos del alcance (era EL contratista del
 * proyecto); la preliquidación conserva su `valor_venta` viejo como
 * `valor_alcance` con `legacy: true` (base ANTERIOR — ver baseMargenDe).
 * null si el proyecto no tiene asignación singular.
 */
export function sintetizarAsignacionLegacy(
  p: Pick<Proyecto, 'asignacion' | 'preliquidacion' | 'liquidacion' | 'compras_reembolsos' | 'snapshot' | 'fecha_creacion'>,
): (Omit<AsignacionContratista, 'id'> & { legacy: true }) | null {
  const asig = p.asignacion
  if (!asig) return null
  const pre = p.preliquidacion
  const estado = estadoAsignacionLegacyDe(p)
  return {
    contratista_id: asig.contratista_id,
    contratista_nombre: asig.contratista_nombre,
    ...(asig.contratista_documento ? { contratista_documento: asig.contratista_documento } : {}),
    habilitacion_snapshot: asig.habilitacion_snapshot,
    ...(asig.evaluacion_snapshot ? { evaluacion_snapshot: asig.evaluacion_snapshot } : {}),
    ...(asig.nota_criterio ? { nota_criterio: asig.nota_criterio } : {}),
    atomos: (p.snapshot.alcance ?? []).map(g => g.grupo),
    modalidad: pre ? modalidadDe(pre) : 'todo_costo',
    ...(pre?.valor_materiales !== undefined ? { valor_materiales: pre.valor_materiales } : {}),
    estado,
    ...(pre ? {
      preliquidacion: {
        // Base ANTERIOR conservada tal cual (venta con impuestos) — jamás se
        // disfraza de CD (condición A; baseMargenDe la rotula).
        valor_alcance: pre.valor_venta,
        valor_contratista: pre.valor_contratista,
        anticipo_pct: pre.anticipo_pct,
        // 02-dic: el desglose de factura viaja tal cual (ausente ⇒ sin_iva).
        ...(pre.modalidad_factura ? { modalidad_factura: pre.modalidad_factura } : {}),
        ...(pre.desglose_factura ? { desglose_factura: pre.desglose_factura } : {}),
        ...(pre.observaciones ? { observaciones: pre.observaciones } : {}),
        definida_por: pre.definida_por,
        fecha_definicion: pre.fecha_definicion,
        ...(pre.aprobada_por ? { aprobada_por: pre.aprobada_por } : {}),
        ...(pre.fecha_aprobacion ? { fecha_aprobacion: pre.fecha_aprobacion } : {}),
        ...(pre.salvedad ? { salvedad: pre.salvedad } : {}),
        ...(pre.anticipo ? { anticipo: pre.anticipo } : {}),
        ...(pre.costo_ejecutado ? { costo_ejecutado: pre.costo_ejecutado } : {}),
        ...(pre.ajuste_pendiente_liquidacion ? { ajuste_pendiente_liquidacion: true } : {}),
      },
    } : {}),
    ...(p.liquidacion ? { liquidacion: { ...p.liquidacion } as unknown as LiquidacionAsignacion } : {}),
    compras_reembolsos: p.compras_reembolsos ?? [],
    legacy: true,
    asignado_por: asig.asignado_por,
    fecha: asig.fecha,
    historial: [entrada(null, estado, 'sistema', asig.fecha,
      'Asignación sintetizada del modelo singular (migración P2-2) — economía copiada del proyecto')],
    fecha_creacion: p.fecha_creacion,
  }
}

/** LECTURA DUAL — el único punto de verdad para consumir asignaciones:
 *  subcolección no vacía → subdocs; vacía con `asignacion` legacy en el padre
 *  → síntesis en memoria (id 'legacy'). Si la síntesis tiene un hueco, lo
 *  tiene también la migración — y los tests lo cazan una sola vez. */
export function asignacionesDe(
  p: Proyecto, subdocs: AsignacionContratista[],
): AsignacionContratista[] {
  if (subdocs.length > 0) return subdocs
  const legacy = sintetizarAsignacionLegacy(p)
  return legacy ? [{ ...legacy, id: 'legacy' }] : []
}

// ── Máquina del proyecto v2 (el switch de consumidores es SB2+) ─────────────

export const ESTADOS_PROYECTO_V2 = [
  'creado', 'en_preparacion', 'en_ejecucion', 'ejecutado', 'entregado_cliente',
  'soporte_recibido', 'enviado_a_facturacion', 'facturado', 'pagado_cliente', 'cerrado',
] as const
export type EstadoProyectoV2 = (typeof ESTADOS_PROYECTO_V2)[number]

/** Re-mapeo de la máquina vieja (migración + lectura). Los estados económicos
 *  colapsan en `en_preparacion`; `liquidado_contratista` deja de ser estado
 *  (derivado: todas las vivas liquidadas) → puente a `pagado_cliente` si hubo
 *  pago, si no `facturado` (hoy 0 casos en prod — defensivo). */
export function mapearEstadoV2(
  estado: string, p?: Pick<Proyecto, 'pago_cliente'>,
): EstadoProyectoV2 {
  switch (estado) {
    case 'contratista_asignado':
    case 'permisos_en_tramite':
    case 'preliquidacion_definida':
    case 'preliquidacion_aprobada':
    case 'anticipo_girado':
      return 'en_preparacion'
    case 'liquidado_contratista':
      return p?.pago_cliente ? 'pagado_cliente' : 'facturado'
    default:
      return (ESTADOS_PROYECTO_V2 as readonly string[]).includes(estado)
        ? (estado as EstadoProyectoV2)
        : 'creado'
  }
}

/** ¿Todas las asignaciones vivas quedaron liquidadas (o canceladas sin
 *  saldo)? — el derivado que reemplaza al estado `liquidado_contratista`;
 *  requisito del cierre. Sin asignaciones → false (no hay a quién liquidar,
 *  pero tampoco evidencia de cierre económico). */
export function asignacionesLiquidadas(asigs: AsignacionContratista[]): boolean {
  if (asigs.length === 0) return false
  return asigs.every(a =>
    a.estado === 'liquidada' ||
    (a.estado === 'cancelada' && (a.cancelacion?.incurrido.total ?? 0) === 0))
}

/**
 * PUENTE MATERIALIZADO hacia `liquidado_contratista` (07-sep, decisión de
 * Giovanny — sale del diagnóstico de Tesoro III):
 *
 * ⚠ EL NOMBRE DEL ESTADO AHORA MIENTE — LEER ANTES DE USARLO.
 * `liquidado_contratista` significaba "se liquidó AL contratista" (singular).
 * Con asignaciones múltiples significa "TODAS las asignaciones están
 * liquidadas" — un hito del PROYECTO, no de un contratista. No se renombra
 * (el ripple no vale la pena: bandeja, reglas, CF de SST, históricos), pero
 * quien lo lea debe saber qué afirma hoy.
 *
 * ⚠ TENSIÓN CONSCIENTE, NO CAMBIO SILENCIOSO: P2-2 declaró este estado
 * DERIVADO (mapearEstadoV2) y aquí se vuelve a ALMACENAR — es una reversión
 * deliberada. Por qué es la elección pragmática correcta: la bandeja "Por
 * cerrar" de Marcela y la CF sincronizarVerificacionSst lo consumen como
 * dato almacenado (sin el write, el cierre del ciclo era INALCANZABLE para
 * los 42 migrados), y al escribirlo heredamos GRATIS la guarda desplegada
 * del padre (liquidado_contratista exige gate SST al_dia) como defensa en
 * profundidad del batch completo.
 *
 * 📚 LECCIÓN (bitácora): convertir un estado en derivado no basta si algo
 * aguas abajo lo consume como dato almacenado. El censo de consumidores de
 * P2-2 miró las reglas y la máquina, pero no las bandejas que filtran por
 * ese valor.
 *
 * true ⟺ el conjunto TRAS el patch queda todo liquidado (canceladas sin
 * incurrido no bloquean) Y el proyecto está en un origen válido de la
 * máquina vieja hacia liquidado (pagado_cliente, o facturado = anticipada).
 * Una directa cerrada con el proyecto aún en ejecución NO transiciona: el
 * hito administrativo llega cuando el ciclo administrativo llegó.
 */
export function puenteLiquidadoContratista(
  asigsTrasPatch: AsignacionContratista[],
  estadoProyecto: string,
): boolean {
  if (estadoProyecto !== 'pagado_cliente' && estadoProyecto !== 'facturado') return false
  return asignacionesLiquidadas(asigsTrasPatch)
}

// ── CIERRE ANTICIPADO DEL PROYECTO (bloque 28-sep) ───────────────────────────
// El nivel PROYECTO de lo que esta máquina ya sabía hacer: estado terminal
// paralelo `cancelado` con motivo tipificado, incurrido registrado (el caso
// general con ceros) y CASCADA — las asignaciones no conciliadas pasan a
// `cancelada` con su propio incurrido en el mismo batch. Con plata afuera,
// el camino `cancelada → liquidada` existente concilia después; sin plata,
// terminal y listo. Sin borrado, nunca.

/** Estados desde los que se puede cancelar: cualquiera ANTES de `facturado`
 *  (con factura real, reversar es territorio administrativo — fuera de este
 *  bloque) y jamás desde un terminal (`cerrado`/`cancelado` dan -1 o ≥ corte). */
export function proyectoCancelable(estado: EstadoProyecto): boolean {
  const i = ESTADOS_PROYECTO_RIEL.indexOf(estado)
  return i >= 0 && i < ESTADOS_PROYECTO_RIEL.indexOf('facturado')
}
const ESTADOS_PROYECTO_RIEL: readonly string[] = [
  'creado', 'contratista_asignado', 'permisos_en_tramite', 'preliquidacion_definida',
  'preliquidacion_aprobada', 'anticipo_girado', 'en_ejecucion', 'ejecutado',
  'entregado_cliente', 'soporte_recibido', 'enviado_a_facturacion', 'facturado',
  'pagado_cliente', 'liquidado_contratista', 'cerrado',
]

export interface DatosCierreAnticipado {
  tipo: TipoCierreAnticipado
  motivo_texto?: string
  proyecto_superviviente?: { id: string; consecutivo: string }
}

/** Cancela el PROYECTO. Devuelve el patch del padre + las cancelaciones en
 *  cascada de cada asignación no conciliada + el resumen re-sincronizado.
 *  null si: estado no cancelable · 'duplicado' sin referencia al
 *  superviviente (o apuntándose a sí mismo) · 'otro' sin texto. */
export function patchCancelarProyecto(
  p: Pick<Proyecto, 'id' | 'estado' | 'snapshot'>,
  asigs: AsignacionContratista[],
  comprasCf: number,
  datos: DatosCierreAnticipado,
  uid: string,
  fecha: Timestamp,
): {
  padre: Partial<Proyecto>
  cancelaciones: { id: string; sub: Partial<AsignacionContratista>; entradaHistorial: EntradaHistorialAsignacion }[]
  resumen: ResumenAsignaciones
  entradaHistorial: { de: EstadoProyecto; a: 'cancelado'; por: string; fecha: Timestamp; motivo: string }
  incurrido: CierreAnticipado['incurrido']
} | null {
  if (!proyectoCancelable(p.estado)) return null
  if (datos.tipo === 'duplicado' &&
      !(datos.proyecto_superviviente?.id && datos.proyecto_superviviente.consecutivo
        && datos.proyecto_superviviente.id !== p.id)) return null
  if (datos.tipo === 'otro' && !datos.motivo_texto?.trim()) return null

  // Incurrido = plata afuera SIN conciliar: anticipos y reembolsos de las
  // asignaciones no liquidadas + TODO lo comprado por NEG (compras_proyecto,
  // CF de C3) — sin ese término el incurrido mentiría por omisión.
  const noLiquidadas = asigs.filter(a => a.estado !== 'liquidada')
  const anticipos = noLiquidadas.reduce((s, a) => s + anticipoTotalDe(a.preliquidacion), 0)
  const reembolsos = noLiquidadas.reduce((s, a) => s + totalComprasReembolsos(a.compras_reembolsos), 0)
  const compras_cf = comprasCf > 0 ? comprasCf : 0
  const incurrido = { anticipos, reembolsos, compras_cf, total: anticipos + reembolsos + compras_cf }

  const motivoCascada = `Cierre anticipado del proyecto (${datos.tipo})` +
    (datos.motivo_texto?.trim() ? ` — ${datos.motivo_texto.trim()}` : '')
  const cancelaciones = asigs
    .filter(a => a.estado !== 'liquidada' && a.estado !== 'cancelada')
    .map(a => {
      const r = patchCancelarAsignacion(a, motivoCascada, uid, fecha)!
      return { id: a.id, sub: r.sub, entradaHistorial: r.entradaHistorial }
    })

  const asigsTras = asigs.map(a => {
    const c = cancelaciones.find(x => x.id === a.id)
    return c ? { ...a, ...c.sub } as AsignacionContratista : a
  })

  const cierre: CierreAnticipado = {
    tipo: datos.tipo,
    ...(datos.motivo_texto?.trim() ? { motivo_texto: datos.motivo_texto.trim() } : {}),
    ...(datos.tipo === 'duplicado' ? { proyecto_superviviente: datos.proyecto_superviviente } : {}),
    incurrido, por: uid, fecha,
  }
  const motivoPadre = `Cierre anticipado — ${datos.tipo}` +
    (datos.proyecto_superviviente ? ` de ${datos.proyecto_superviviente.consecutivo}` : '') +
    (datos.motivo_texto?.trim() ? ` · ${datos.motivo_texto.trim()}` : '') +
    ` · incurrido ${incurrido.total}`
  return {
    padre: { estado: 'cancelado', cierre_anticipado: cierre, fecha_actualizacion: fecha },
    cancelaciones,
    resumen: resumenAsignacionesDe(asigsTras, p.snapshot),
    entradaHistorial: { de: p.estado, a: 'cancelado', por: uid, fecha, motivo: motivoPadre },
    incurrido,
  }
}
