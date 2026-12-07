// Modelo del Proyecto (SIGP F2.1.a) — columna vertebral de Ejecución.
//
// Un proyecto NACE automáticamente al aprobar una cotización (1 proyecto por
// cotización, idempotente: el id del doc ES el id de la cotización de origen).
// El snapshot es COPIA de la versión aprobada — nunca referencia: si la
// cotización evolucionara después, el proyecto conserva lo pactado.
//
// En F2.1.a solo existe el estado inicial 'creado'; las transiciones las
// agregan F2.1.b (asignación), F2.1.c (preliquidación) y F2.1.d (ejecución).

import type { Timestamp } from 'firebase/firestore'
import { subtotalesPorGrupo, modoAgrupacionDe, actividadesDe, GRUPO_OTROS_ID } from './cotizacion'
import type { Cotizacion, VersionCotizacion, EsquemaTributario } from './cotizacion'
import { esCoordenadaValida } from '../../utils/geo'
import type { CoordenadasSitio } from '../../utils/geo'
import { totalConIvaDe } from './desgloseFactura'
import type { ModalidadFactura, DesgloseFactura } from './desgloseFactura'

// ── Estados (enum completo del ciclo de vida; ver capítulo 6 del CLAUDE.md) ──

// Los estados desde 'facturado' pertenecen al MÓDULO FUTURO de Gerencia
// Administrativa (facturación, pago del cliente, saldo al contratista con su
// gate de pago-cliente-primero). Gerencia de Proyectos llega HASTA
// 'enviado_a_facturacion' (handoff).
export const ESTADOS_PROYECTO = [
  'creado',
  'contratista_asignado',
  'permisos_en_tramite',
  'preliquidacion_definida',
  'preliquidacion_aprobada',
  'anticipo_girado',
  'en_ejecucion',
  'ejecutado',
  'entregado_cliente',
  'soporte_recibido',
  'enviado_a_facturacion',
  'facturado',
  'pagado_cliente',
  'liquidado_contratista',
  'cerrado',
] as const

/** Primer estado del tramo de Gerencia Administrativa (módulo futuro). */
export const ESTADO_INICIO_ADMINISTRATIVA: (typeof ESTADOS_PROYECTO)[number] = 'facturado'

/** Cierre anticipado (bloque 28-sep): `cancelado` es un estado TERMINAL
 *  PARALELO, fuera del riel lineal (precedente: `aceptada` en solicitudes).
 *  Los gates por `ESTADOS_PROYECTO.indexOf()` devuelven -1 para él — se
 *  comporta como "antes de creado" y las puertas de progresión quedan
 *  cerradas solas (censo del paso 0); los puntos que necesitan trato
 *  explícito (obra espejo, reembolsos, pickers de OC, bandeja administrativa,
 *  indicadores) lo reciben por nombre. */
export type EstadoProyecto = (typeof ESTADOS_PROYECTO)[number] | 'cancelado'

export const esProyectoCancelado = (p: Pick<Proyecto, 'estado'>): boolean =>
  p.estado === 'cancelado'

/** indexOf del RIEL para un estado que puede ser 'cancelado' (paralelo):
 *  devuelve -1, que se comporta como "antes de creado" — los gates de
 *  progresión `idx >= indexOf(x)` quedan CERRADOS solos. Único punto de
 *  cast del union (censo del paso 0). */
export const idxRiel = (e: EstadoProyecto): number =>
  (ESTADOS_PROYECTO as readonly string[]).indexOf(e)

export const ESTADO_PRY_LABEL: Record<EstadoProyecto, string> = {
  creado: 'Creado',
  contratista_asignado: 'Contratista asignado',
  permisos_en_tramite: 'Permisos en trámite',
  preliquidacion_definida: 'Preliquidación definida',
  preliquidacion_aprobada: 'Preliquidación aprobada',
  anticipo_girado: 'Anticipo girado',
  en_ejecucion: 'En ejecución',
  ejecutado: 'Ejecutado',
  entregado_cliente: 'Entregado al cliente',
  soporte_recibido: 'Soporte recibido',
  enviado_a_facturacion: 'Enviado a facturación',
  facturado: 'Facturado',
  pagado_cliente: 'Pagado por el cliente',
  liquidado_contratista: 'Liquidado al contratista',
  cerrado: 'Cerrado',
  cancelado: 'Cancelado',
}

// Semánticos de progreso (sin azules — manual de marca): grises al inicio,
// ámbar/amarillo en trámites, lima/verde en ejecución, esmeralda al cierre.
export const ESTADO_PRY_COLOR: Record<EstadoProyecto, string> = {
  creado: 'bg-gray-100 text-gray-700',
  contratista_asignado: 'bg-stone-200 text-stone-700',
  permisos_en_tramite: 'bg-amber-100 text-amber-800',
  preliquidacion_definida: 'bg-yellow-100 text-yellow-800',
  preliquidacion_aprobada: 'bg-lime-100 text-lime-800',
  anticipo_girado: 'bg-emerald-50 text-emerald-700',
  en_ejecucion: 'bg-brand-50 text-brand-700',
  ejecutado: 'bg-green-100 text-green-800',
  entregado_cliente: 'bg-emerald-50 text-emerald-700',
  soporte_recibido: 'bg-emerald-100 text-emerald-800',
  enviado_a_facturacion: 'bg-gray-200 text-gray-700',
  facturado: 'bg-orange-100 text-orange-800',
  pagado_cliente: 'bg-emerald-200 text-emerald-900',
  liquidado_contratista: 'bg-lime-200 text-lime-900',
  cerrado: 'bg-gray-200 text-gray-800',
  cancelado: 'bg-rose-100 text-rose-800',
}

// ── Cierre anticipado (bloque 28-sep) ────────────────────────────────────────
// Tercer caso real (fuerza mayor · el duplicado 025/056 · el que venga): el
// caso GENERAL con ceros, no un atajo. Al cancelar se registra lo INCURRIDO
// (anticipos + reembolsos de las asignaciones + compras de la CF — sin este
// último término el incurrido mentiría por omisión); $0 → terminal y listo;
// >$0 → las asignaciones quedan `cancelada` esperando su `cancelada →
// liquidada`, que ya existe (P2-2). Sin borrado, nunca.

export const TIPOS_CIERRE_ANTICIPADO = [
  'fuerza_mayor',
  'desistimiento_cliente',
  'duplicado',
  'modificacion_no_prospero',
  'otro',
] as const
export type TipoCierreAnticipado = (typeof TIPOS_CIERRE_ANTICIPADO)[number]

export const TIPO_CIERRE_LABEL: Record<TipoCierreAnticipado, string> = {
  fuerza_mayor: 'Fuerza mayor',
  desistimiento_cliente: 'Desistimiento del cliente',
  duplicado: 'Duplicado de otro proyecto',
  modificacion_no_prospero: 'Modificación que no prosperó',
  otro: 'Otro',
}

export interface CierreAnticipado {
  tipo: TipoCierreAnticipado
  /** Obligatorio en 'otro'; opcional en el resto. */
  motivo_texto?: string
  /** OBLIGATORIO cuando tipo = 'duplicado' — referencia al proyecto que
   *  sobrevive, jamás texto libre (un duplicado sin decir de qué es duplicado
   *  no le sirve a nadie dentro de seis meses). */
  proyecto_superviviente?: { id: string; consecutivo: string }
  /** Lo ya incurrido al cancelar — la foto que hace del cierre el caso
   *  general con ceros. `compras_cf` viene de `compras_proyecto` (OCs
   *  compradas + menores, mantenido por la CF de C3). */
  incurrido: { anticipos: number; reembolsos: number; compras_cf: number; total: number }
  por: string
  fecha: Timestamp
}

// ── Asignación de contratista (F2.1.b) ──
//
// Evidencia ISO (9001 §8.4 / 45001 §8.1.4): al asignar se CONGELA el estado
// de habilitación del contratista (y su evaluación si el registro la tuviera)
// → prueba de que era un proveedor calificado en ese momento. El registro
// actual de `contratistas` solo tiene `estado: activo|inactivo` (la
// habilitación la administra Gestión Administrativa sobre ese campo); la
// evaluación formal vive en el SGI (FT Selección y Reevaluación de
// Proveedores). `evaluacion_snapshot` queda previsto para cuando el registro
// incorpore esos datos.

export interface AsignacionProyecto {
  contratista_id: string
  contratista_nombre: string           // SNAPSHOT — no referencia viva
  contratista_documento?: string       // NIT o cédula al momento de asignar
  habilitacion_snapshot: {
    estado: string                     // 'activo' = habilitado al asignar
    fuente: string                     // de dónde se leyó (trazabilidad)
    fecha_consulta: Timestamp
  }
  evaluacion_snapshot?: {
    puntaje?: number
    fecha?: Timestamp
    detalle?: string
  }
  asignado_por: string
  fecha: Timestamp
  nota_criterio?: string
}

/** Gate de asignación: solo contratistas HABILITADOS (estado activo). */
export const contratistaAsignable = (c: { estado?: string }) => c.estado === 'activo'

/**
 * Construye el snapshot de asignación (puro — testeable). Lanza si el
 * contratista no está habilitado: el gate no es solo de UI.
 */
export function construirAsignacion(
  contratista: { id: string; nombre: string; nit?: string; cedula?: string; estado: string },
  uid: string,
  fecha: Timestamp,
  notaCriterio?: string,
): AsignacionProyecto {
  if (!contratistaAsignable(contratista))
    throw new Error('Solo se pueden asignar contratistas habilitados (estado activo)')
  const documento = contratista.nit || contratista.cedula
  return {
    contratista_id: contratista.id,
    contratista_nombre: contratista.nombre,
    ...(documento ? { contratista_documento: documento } : {}),
    habilitacion_snapshot: {
      estado: contratista.estado,
      fuente: 'contratistas.estado — habilitación administrada por Gestión Administrativa',
      fecha_consulta: fecha,
    },
    asignado_por: uid,
    fecha,
    ...(notaCriterio?.trim() ? { nota_criterio: notaCriterio.trim() } : {}),
  }
}

// ── Permisos de ingreso (F2.1.b) ──

export const ESTADOS_PERMISOS = ['solicitado', 'aprobado', 'negado', 'no_requiere'] as const
export type EstadoPermisos = (typeof ESTADOS_PERMISOS)[number]

export const PERMISOS_LABEL: Record<EstadoPermisos, string> = {
  solicitado: 'Solicitado',
  aprobado: 'Aprobado',
  negado: 'Negado',
  no_requiere: 'No requiere',
}

export const PERMISOS_COLOR: Record<EstadoPermisos, string> = {
  solicitado: 'bg-amber-100 text-amber-800',
  aprobado: 'bg-emerald-100 text-emerald-800',
  negado: 'bg-red-100 text-red-700',
  no_requiere: 'bg-gray-100 text-gray-600',
}

export interface PermisosProyecto {
  estado: EstadoPermisos
  fecha_solicitud?: Timestamp
  fecha_respuesta?: Timestamp
  entidad_responsable?: string
  adjunto_url?: string
  adjunto_nombre?: string
  nota?: string
}

// ── Preliquidación (F2.1.c) ──
//
// Corazón financiero del proyecto: cuánto vale la venta (del snapshot, solo
// lectura), cuánto se le paga al contratista (tecleado) y qué utilidad queda.
// SEGREGACIÓN DE FUNCIONES: la define el área de proyectos; la APRUEBA y
// registra el anticipo SOLO gerencia_administrativa (quien define ≠ quien
// desembolsa). El pago del cliente y el saldo del contratista son F2.1.d.

/** Una corrección de VALOR sobre un giro registrado — traza SOLO-CRECER
 *  (28-oct, C3 del bloque anticipos múltiples): nada se reescribe en el
 *  lugar; cada corrección se APPENDEA aquí y SALE en el PDF del contratista. */
export interface CorreccionGiro {
  fecha: Timestamp
  por: string
  por_nombre?: string
  valor_anterior: number
  valor_nuevo: number
  motivo: string
}

/** UN giro de anticipo. Desde el 28-oct (anticipos múltiples) los giros viven
 *  en `preliquidacion.giros[]` — LISTA append-only: un giro jamás se borra
 *  (anulación = marcador `anulado`, corrección = entrada en `correcciones`).
 *  El campo singular `anticipo` quedó como forma LEGACY pre-migración; todo
 *  consumidor lee por `girosDe()`/`anticipoTotalDe()` (asignacion.ts). */
export interface AnticipoGirado {
  fecha: Timestamp
  valor: number
  evidencia_url?: string
  evidencia_nombre?: string
  registrado_por: string
  /** Nombre denormalizado del momento del acto (patrón 19-oct). */
  por_nombre?: string
  /** SOLO giros ADICIONALES (C1b, 28-oct): el MOTIVO de la insuficiencia —
   *  por qué lo ya girado no alcanzó. Obligatorio en el builder del giro
   *  adicional; ausente en el primer giro. */
  motivo?: string
  /** Anulación SOFT (cero borrado físico, restricción 5.1): el giro queda en
   *  la lista marcado y FUERA de la suma. Solo patchCorregirAnticipo. */
  anulado?: { fecha: Timestamp; por: string; por_nombre?: string; motivo: string }
  /** Correcciones de valor, append-only (C3). */
  correcciones?: CorreccionGiro[]
}

// ── Modalidad de contratación (24-jul) ──
export const MODALIDADES_CONTRATISTA = ['todo_costo', 'solo_mano_obra'] as const
export type ModalidadContratista = (typeof MODALIDADES_CONTRATISTA)[number]
export const MODALIDAD_CONTRATISTA_LABEL: Record<ModalidadContratista, string> = {
  todo_costo: 'Todo costo (el contratista incluye materiales)',
  solo_mano_obra: 'Solo mano de obra (NEG compra los materiales)',
}
/** Modalidad efectiva: ausente (históricos) = 'todo_costo'. */
export const modalidadDe = (
  p: Pick<PreliquidacionProyecto, 'modalidad_contratista'>,
): ModalidadContratista => p.modalidad_contratista ?? 'todo_costo'

export interface PreliquidacionProyecto {
  /** Copiado del snapshot al definir (evidencia congelada, no editable). */
  valor_venta: number
  /** Total que NEG paga al contratista (acepta expresiones al teclear). */
  valor_contratista: number
  /** Venta ANTES de IVA, congelada al definir junto a valor_venta (01-dic).
   *  Ausente en preliquidaciones históricas — NO se reescriben: los
   *  consumidores derivan la base de la versión de cotización. */
  valor_venta_antes_iva?: number
  /** % de anticipo configurable por proyecto (default 50). Desde el 02-dic
   *  se aplica sobre el TOTAL CON IVA del desglose de factura (en sin_iva —
   *  y en todo histórico — es el mismo valor_contratista de siempre). */
  anticipo_pct: number
  /** Desglose IVA/AIU (02-dic) — cómo FACTURA el contratista. Ausente en
   *  históricos ⇒ 'sin_iva' (migración perezosa, ver desgloseFactura.ts). */
  modalidad_factura?: ModalidadFactura
  /** Copia congelada de los componentes + derivados (base_antes_iva ==
   *  valor_contratista; total_con_iva = base + IVA). */
  desglose_factura?: DesgloseFactura
  /** Modalidad de contratación (24-jul): se fija al DEFINIR y se CONGELA con
   *  la aprobación — la línea base del presupuesto no se mueve después (NO
   *  entra al path de corrección del Hotfix B). Ausente en históricos =
   *  'todo_costo'. */
  modalidad_contratista?: ModalidadContratista
  /** Presupuesto de MATERIALES que compra NEG — solo en 'solo_mano_obra'
   *  (requerido al definir en esa modalidad; ausente en 'todo_costo'). */
  valor_materiales?: number
  /** Observación por ítem del alcance (keyed por claveItemAlcance). Opcional.
   *  Precisa de qué trata la actividad y dónde ejecutarla — SALE en el
   *  documento del contratista. */
  observaciones?: Record<string, string>
  definida_por: string
  fecha_definicion: Timestamp
  aprobada_por?: string
  fecha_aprobacion?: Timestamp
  /** Respaldo controlado (23-jul): cuando aprueba alguien distinto de
   *  gerencia_administrativa (gerencia_general/gestion_integral/admin), la
   *  SALVEDAD es obligatoria — por qué no aprobó la titular. Ausente cuando
   *  aprueba la titular. La regla de Firestore la exige. */
  salvedad?: string
  anticipo?: AnticipoGirado
  /** Indicador ISO 3 (proyección presupuestal): costo EJECUTADO real del
   *  proyecto (el proyectado es el valor de la cotización/matriz). Se captura
   *  al cierre de la ejecución. Meta: ejecutado/proyectado en 90–110 %. */
  costo_ejecutado?: number
  /** Hotfix 23-jul — una corrección hecha durante la EJECUCIÓN (tramo
   *  en_ejecucion…enviado_a_facturacion) no exige re-aprobación ni frena el
   *  proyecto: queda marcada aquí y la RECONCILIA Gerencia Administrativa en
   *  la LIQUIDACIÓN (Bloque 3 del módulo administrativo), viendo la
   *  preliquidación + los ajustes con su justificación + el costo real. */
  ajuste_pendiente_liquidacion?: boolean
}

// ── Módulo Gerencia Administrativa · Bloque 1 (22-jul-2026) ──────────────────
//
// El SIGP REGISTRA y controla — NO ejecuta dinero ni genera factura
// electrónica (eso vive en los sistemas externos del área). La factura se
// registra como evidencia y dispara enviado_a_facturacion → facturado.

/** Registro de la factura emitida (en el sistema contable externo).
 *
 *  ⚠ NÚMERO Y CUFE NO SE EDITAN EN NINGÚN CAMINO (decisión 08-oct, caso
 *  FV 1807-1809): el CUFE es la huella de la DIAN sobre un documento que ya
 *  existe en el mundo — reescribirlo haría que el panel contradiga a la
 *  DIAN. Un documento fiscal no se corrige: SE REEMPLAZA. El camino es
 *  patchAnularFactura (la anulada queda congelada en facturas_anuladas con
 *  su CUFE intacto, referenciando la nota crédito) + registrar la correcta
 *  como registro NUEVO. No agregar jamás una vía de edición. */
export interface FacturacionProyecto {
  numero: string               // número de la factura (del sistema externo)
  fecha: Timestamp             // fecha de emisión
  valor: number                // valor facturado
  cufe?: string                // CUFE de la factura electrónica (opcional)
  adjunto_url?: string         // PDF de la factura (opcional, Storage)
  adjunto_nombre?: string
  registrado_por: string
  fecha_registro: Timestamp
}

/** Factura ANULADA (08-oct): el registro completo CONGELADO tal cual era —
 *  número y CUFE intactos, porque es un hecho fiscal que ocurrió — más el
 *  acto de anulación con su nota crédito (la referencia fiscal del reverso,
 *  OBLIGATORIA). Append-only en `facturas_anuladas`: visible para siempre. */
/** FACTURACIÓN PARCIAL (07-nov — caso PRY-2026-058/SENA: el cliente autoriza
 *  facturar por avance y el objeto único no admitía varios hechos — el mismo
 *  antipatrón de `anticipo` y del pago único, tercera vez). La LISTA es la
 *  forma canónica (`proyecto.facturas[]`, append-only); `facturacion`
 *  singular queda como legacy leída en dual por `facturasDe()` — el primer
 *  write nuevo la materializa como facturas[0], SIN reinterpretar nada.
 *  Anulación por MARCADOR dentro de la factura (nota crédito obligatoria,
 *  como siempre); `facturas_anuladas` queda como histórico congelado de la
 *  era del objeto único. */
export interface FacturaProyecto extends FacturacionProyecto {
  /** Bloque 2 (corte de obra): el corte emitido que SUSTENTA esta factura. */
  corte_id?: string
  corte_consecutivo?: string
  /** Anulación soft — la factura queda como hecho fiscal registrado FUERA de
   *  la suma, con su nota crédito (el reverso fiscal, obligatorio). */
  anulada?: { fecha: Timestamp; por: string; por_nombre?: string; motivo: string; nota_credito: string }
}

export interface FacturaAnulada extends FacturacionProyecto {
  motivo_anulacion: string
  nota_credito: string
  anulada_por: string
  fecha_anulacion: Timestamp
}

// Administrativa · Bloque 2 (22-jul-2026) — pago del cliente.
// Supuesto ACTUAL (moldeable): UN pago total. Si el área confirma pagos
// parciales, un bloque futuro agrega `abonos[]` y este registro pasa a ser
// el consolidado — la forma de objeto único no estorba esa extensión.

export const MEDIOS_PAGO = ['transferencia', 'cheque', 'consignacion', 'otro'] as const
export type MedioPago = (typeof MEDIOS_PAGO)[number]
export const MEDIO_PAGO_LABEL: Record<MedioPago, string> = {
  transferencia: 'Transferencia',
  cheque: 'Cheque',
  consignacion: 'Consignación',
  otro: 'Otro',
}

/** Registro del pago recibido del cliente (el dinero se mueve en bancos —
 *  el SIGP solo REGISTRA la evidencia). */
export interface PagoClienteProyecto {
  fecha: Timestamp             // fecha del pago
  valor: number
  medio: MedioPago
  comprobante_url?: string     // comprobante (opcional, Storage)
  comprobante_nombre?: string
  registrado_por: string
  fecha_registro: Timestamp
}

// ── Liquidación del contratista (Administrativa · Bloque 3b, 23-jul-2026) ────
//
// Cierra el ciclo: tras el pago del cliente y con el gate SST en 'al_dia',
// Gerencia Administrativa concilia lo pactado con la realidad y liquida.
// MODELO NEG: la preliquidación (`valor_contratista`) es MANO DE OBRA (NEG
// compra los materiales); las compras que hace el contratista y NEG le
// reconoce van en LÍNEA PROPIA (`compras_reembolsos`), separada de la mano
// de obra. El SIGP registra/controla — no ejecuta dinero.

/** Compra/reembolso reconocido al contratista. La capturan los GESTORES
 *  durante el proyecto (con traza en historial); la reconoce la liquidación. */
export interface CompraReembolso {
  concepto: string
  valor: number
  soporte_url?: string         // factura/recibo (opcional, Storage)
  soporte_nombre?: string
  registrado_por: string
  fecha: Timestamp
}

/** Deducción de la liquidación. Estructura MOLDEABLE a propósito: los tipos
 *  de retención (garantía, ReteICA, etc.) se definen con el área — por ahora
 *  concepto libre + valor, lista normalmente vacía. NO cablear tipos aún. */
export interface RetencionLiquidacion {
  concepto: string
  valor: number
}

/** Registro de la liquidación (evidencia del cierre financiero con el
 *  contratista). `diferencia` = total_final − mano de obra VIGENTE: las
 *  correcciones de ejecución ya viven dentro de la mano de obra con su traza
 *  (se listan como `ajustes_reconocidos`); el delta restante son las
 *  compras/reembolsos. */
export interface LiquidacionProyecto {
  /** LIQUIDACIÓN ANTICIPADA (23-jul): por acuerdo entre Gerencia de
   *  Proyectos y Administrativa se paga al contratista ANTES de cobrar
   *  (desde `facturado`, saltando SOLO `pagado_cliente`). El gate SST
   *  al_dia sigue siendo INNEGOCIABLE y el cierre exigirá el cobro. */
  liquidacion_anticipada?: boolean
  /** Motivo del acuerdo — obligatorio en la anticipada (la regla lo exige). */
  justificacion_anticipada?: string
  /** Constancia del acuerdo: con quién (Gerencia de Proyectos) y cuándo. */
  acuerdo_con?: string
  acuerdo_fecha?: Timestamp
  /** Mano de obra vigente al liquidar (= preliquidacion.valor_contratista). */
  mano_obra: number
  /** Snapshot de las compras/reembolsos reconocidos. */
  compras_reembolsos: CompraReembolso[]
  /** Motivos de los ajustes en ejecución reconciliados aquí (del historial). */
  ajustes_reconocidos: string[]
  retenciones: RetencionLiquidacion[]
  total_final: number          // mano_obra + Σ compras_reembolsos
  diferencia: number           // total_final − mano_obra (Σ compras)
  es_igual: boolean            // sin compras y sin ajustes → igual a la preliquidación
  anticipo_girado: number      // el giro REAL descontado
  saldo_final: number          // total_final − anticipo_girado − Σ retenciones
  liquidada_por: string
  fecha: Timestamp
  observaciones?: string
}

export const totalComprasReembolsos = (compras?: CompraReembolso[]): number =>
  (compras ?? []).reduce((s, c) => s + (c.valor || 0), 0)

export const totalRetenciones = (retenciones?: RetencionLiquidacion[]): number =>
  (retenciones ?? []).reduce((s, r) => s + (r.valor || 0), 0)

/** Total contratista final = mano de obra + Σ compras/reembolsos. */
export const totalContratistaFinal = (manoObra: number, compras?: CompraReembolso[]): number =>
  manoObra + totalComprasReembolsos(compras)

/** Saldo final = total final − anticipo GIRADO real − Σ retenciones.
 *  Puede ser negativo (sobre-giro) — jamás se recorta en silencio. */
export const saldoFinalLiquidacion = (
  totalFinal: number, anticipoGirado: number, retenciones?: RetencionLiquidacion[],
): number => totalFinal - anticipoGirado - totalRetenciones(retenciones)

/** ¿Liquidable en este estado? Solo tras el pago del cliente (el gate SST
 *  'al_dia' se exige aparte — regla viva en prod vía get(verificaciones_sst)). */
export const puedeLiquidarseEn = (estado: EstadoProyecto): boolean =>
  estado === 'pagado_cliente'

/** MÁQUINA DE ESTADOS de la liquidación (explícita, 23-jul):
 *   pagado_cliente → liquidado_contratista  (NORMAL, gate al_dia)
 *   facturado → liquidado_contratista       (ANTICIPADA: gate al_dia +
 *     marca + justificación + constancia del acuerdo)
 *   cualquier otro origen → PROHIBIDO.
 *  Innegociable: gate SIEMPRE; nunca antes de `facturado`; solo se salta
 *  UN estado (pagado_cliente). */
export const puedeLiquidarseAnticipadoEn = (estado: EstadoProyecto): boolean =>
  estado === 'facturado'

/** ¿El cobro al cliente sigue pendiente? Cubre el caso normal (`facturado`)
 *  y el liquidado ANTICIPADO cuyo pago se registra después (sin cambiar el
 *  estado — ya avanzó). Alimenta la sección "Por cobrar". */
export const pagoClientePendiente = (
  p: Pick<Proyecto, 'estado' | 'pago_cliente'>,
): boolean =>
  p.estado === 'facturado' ||
  (p.estado === 'liquidado_contratista' && !p.pago_cliente)

/** INTEGRIDAD del cierre: no se cierra con cuenta por cobrar abierta — un
 *  liquidado anticipadamente exige el pago del cliente registrado.
 *  Parte B (28-oct): tampoco con un SALDO DE CONTRATISTA sin pagar —
 *  "cerrar un proyecto con un saldo sin pagar sería cerrar sobre una
 *  mentira". El contador `saldos_pendientes` lo mantiene el resumen
 *  (ausente = 0: censo 26-oct, cero liquidadas históricas — toda liquidada
 *  futura nace con el contador del bundle B). */
export const puedeCerrarseProyecto = (
  p: Pick<Proyecto, 'estado' | 'pago_cliente'>
    & Partial<Pick<Proyecto, 'facturacion' | 'facturas' | 'snapshot'>>
    & { resumen_asignaciones?: Pick<ResumenAsignaciones, 'saldos_pendientes'> },
): boolean => p.estado === 'liquidado_contratista' && !!p.pago_cliente
  && (p.resumen_asignaciones?.saldos_pendientes ?? 0) === 0
  // Facturación parcial (07-nov): el cierre exige facturación COMPLETA, no
  // "una factura cualquiera". Solo aplica a proyectos con la LISTA (la era
  // del singular queda como estaba — llegar a liquidado ya implicaba la
  // factura; sin reinterpretar el pasado).
  && (p.facturas == null || facturacionCompletaDe(p as Pick<Proyecto, 'facturas' | 'facturacion' | 'snapshot'>))

// ── Facturas: anular y reemplazar, nunca editar (08-oct) ────────────────────

/** ANULAR la factura vigente (facturado → enviado_a_facturacion): la
 *  congela íntegra en facturas_anuladas (CUFE intacto) con motivo + nota
 *  crédito OBLIGATORIOS, retira la vigente y revierte el estado con traza.
 *  null si no hay factura vigente, falta motivo/nota, o hay PAGO registrado
 *  encima (anular una factura cobrada es otro acto — borde declarado). El
 *  mismo builder valida el botón y ejecuta. El caller mapea `facturacion:
 *  null` a deleteField(). */
export function patchAnularFactura(
  p: Pick<Proyecto, 'estado' | 'facturacion' | 'facturas_anuladas' | 'pago_cliente' | 'historial'>,
  motivo: string,
  notaCredito: string,
  uid: string,
  ahora: Timestamp,
  nombre?: string,             // 19-oct: por_nombre denormalizado en la entrada nueva
): {
  estado: 'enviado_a_facturacion'
  facturacion: null
  facturas_anuladas: FacturaAnulada[]
  historial: EntradaHistorialProyecto[]
  fecha_actualizacion: Timestamp
} | null {
  if (p.estado !== 'facturado' || !p.facturacion) return null
  if (!motivo.trim() || !notaCredito.trim()) return null
  if (p.pago_cliente) return null
  const anulada: FacturaAnulada = {
    ...p.facturacion,
    motivo_anulacion: motivo.trim(),
    nota_credito: notaCredito.trim(),
    anulada_por: uid,
    fecha_anulacion: ahora,
  }
  return {
    estado: 'enviado_a_facturacion',
    facturacion: null,
    facturas_anuladas: [...(p.facturas_anuladas ?? []), anulada],
    historial: [...p.historial, {
      de: 'facturado', a: 'enviado_a_facturacion', por: uid, fecha: ahora,
      ...(nombre ? { por_nombre: nombre } : {}),
      motivo: `Factura ${p.facturacion.numero} ANULADA (nota crédito ${notaCredito.trim()}): ${motivo.trim()} — el registro queda congelado en facturas anuladas; la correcta se registra como factura nueva`,
    }],
    fecha_actualizacion: ahora,
  }
}

/** La GUARDA del registro: facturas previas del MISMO sitio+cliente en
 *  cualquier proyecto (vigentes Y anuladas) — para verlas ANTES de facturar.
 *  No bloquea: parciales y agrupadas son legítimas (FV-1795 y FV1800 cubren
 *  varios proyectos cada una); pero nadie factura dos veces sin haber visto
 *  la primera. */
export function facturasPreviasDelSitio(
  proyectos: Pick<Proyecto, 'id' | 'consecutivo' | 'snapshot' | 'facturacion' | 'facturas_anuladas'>[],
  proyectoId: string,
  sitio: string | undefined,
  cliente: string | undefined,
): { consecutivo: string; numero: string; fecha?: Timestamp; valor: number; vigente: boolean }[] {
  const s = (sitio ?? '').trim().toLowerCase()
  const c = (cliente ?? '').trim().toLowerCase()
  if (!s) return []
  const res: { consecutivo: string; numero: string; fecha?: Timestamp; valor: number; vigente: boolean }[] = []
  for (const p of proyectos) {
    if (p.id === proyectoId) continue
    if ((p.snapshot?.nombre_sitio ?? '').trim().toLowerCase() !== s) continue
    if ((p.snapshot?.cliente ?? '').trim().toLowerCase() !== c) continue
    // Dual (07-nov): vivas y anuladas de la LISTA + el legacy singular + el
    // histórico de la era del objeto único — todas a la vista.
    for (const f of facturasDe(p))
      res.push({ consecutivo: p.consecutivo, numero: f.numero, fecha: f.fecha, valor: f.valor, vigente: !f.anulada })
    for (const a of p.facturas_anuladas ?? [])
      res.push({ consecutivo: p.consecutivo, numero: a.numero, fecha: a.fecha, valor: a.valor, vigente: false })
  }
  return res
}

/** ¿Este número de factura ya está registrado en OTRO proyecto? (aviso
 *  informativo de factura AGRUPADA — jamás bloquea). */
export function numeroFacturaEnOtroProyecto(
  proyectos: Pick<Proyecto, 'id' | 'consecutivo' | 'facturacion' | 'facturas'>[],
  proyectoId: string,
  numero: string,
): string[] {
  const n = numero.trim().toLowerCase().replace(/\s+/g, '')
  if (!n) return []
  return proyectos
    .filter(p => p.id !== proyectoId && facturasVivasDe(p).some(f => (f.numero ?? '').trim().toLowerCase().replace(/\s+/g, '') === n))
    .map(p => p.consecutivo)
}

// ── Facturación PARCIAL (07-nov) — la lista como forma canónica ─────────────

type ProyectoFacturable = Pick<Proyecto, 'facturacion' | 'facturas'>

/** Lectura DUAL: la lista canónica, o el singular legacy como facturas[0]
 *  virtual ("el primer elemento, sin reinterpretar"). */
export const facturasDe = (p: ProyectoFacturable): FacturaProyecto[] =>
  p.facturas ?? (p.facturacion ? [p.facturacion as FacturaProyecto] : [])

/** Facturas NO anuladas — las que suman. */
export const facturasVivasDe = (p: ProyectoFacturable): FacturaProyecto[] =>
  facturasDe(p).filter(f => !f.anulada)

/** Σ facturada viva. */
export const totalFacturadoDe = (p: ProyectoFacturable): number =>
  facturasVivasDe(p).reduce((s, f) => s + (f.valor || 0), 0)

/** FACTURADO ahora significa facturación COMPLETA: Σ vivas ≥ valor del
 *  proyecto. Una parcial no está "facturada" — dejar el estado como estaba
 *  haría mentir al riel (decisión Giovanny 07-nov). */
export const facturacionCompletaDe = (
  p: ProyectoFacturable & Pick<Proyecto, 'snapshot'>,
): boolean => {
  const total = totalFacturadoDe(p)
  return total > 0 && total >= (p.snapshot?.valor_venta ?? 0)
}

/** Estados donde se REGISTRA factura: desde `en_ejecucion` (la realidad del
 *  contrato SENA — se factura por avance, no al final) hasta `facturado`
 *  incluido (un adicional que reabre la cuenta). Antes del arranque de obra
 *  no hay qué facturar; después del pago es territorio cerrado. */
export const ESTADOS_REGISTRO_FACTURA: readonly EstadoProyecto[] = [
  'en_ejecucion', 'ejecutado', 'entregado_cliente', 'soporte_recibido',
  'enviado_a_facturacion', 'facturado',
]

/** Registrar una factura (parcial o final). La transición a `facturado`
 *  ocurre SOLO cuando la Σ completa el valor Y el proyecto ya hizo el
 *  handoff (una parcial en ejecución jamás salta el riel; si la Σ se
 *  completa antes del handoff, el handoff la reconoce — ver
 *  `estadoHandoffConFacturas`). Devuelve el aviso de SOBRE-facturación
 *  (advertencia con constancia, jamás bloqueo — patrón sobre-giro). */
export function patchRegistrarFacturaParcial(
  p: Pick<Proyecto, 'estado' | 'facturacion' | 'facturas' | 'snapshot' | 'historial'>,
  factura: Omit<FacturaProyecto, 'anulada'>,
  uid: string,
  ahora: Timestamp,
  nombre?: string,
  /** Facturable del corte referenciado (corte de obra, 08-nov): con él la
   *  aritmética POR CORTE queda en la constancia — si la Σ de facturas vivas
   *  contra ese corte supera su facturable, se advierte con las dos cifras a
   *  la vista (jamás se bloquea — patrón sobre-giro). */
  corteTotal?: number,
): {
  padre: {
    facturas: FacturaProyecto[]
    total_facturado: number
    facturacion: null          // el caller lo mapea a deleteField() (materialización del legacy)
    estado?: 'facturado'
    historial: EntradaHistorialProyecto[]
    fecha_actualizacion: Timestamp
  }
  total: number
  completa: boolean
  sobrepasa: boolean
  /** Σ de facturas vivas contra el MISMO corte (incluida esta) vs. su
   *  facturable — solo cuando la factura referencia un corte y se pasó
   *  `corteTotal`. */
  sobrepasaCorte: boolean
  facturadoCorte: number
} | null {
  if (!ESTADOS_REGISTRO_FACTURA.includes(p.estado)) return null
  if (!factura.numero?.trim() || !(factura.valor > 0)) return null
  const facturas: FacturaProyecto[] = [...facturasDe(p), factura]
  const total = facturas.filter(f => !f.anulada).reduce((s, f) => s + (f.valor || 0), 0)
  const valorProyecto = p.snapshot?.valor_venta ?? 0
  const completa = total >= valorProyecto
  const sobrepasa = total > valorProyecto
  const facturadoCorte = factura.corte_id
    ? facturas.filter(f => !f.anulada && f.corte_id === factura.corte_id).reduce((s, f) => s + (f.valor || 0), 0)
    : 0
  const sobrepasaCorte = factura.corte_id != null && corteTotal != null && facturadoCorte > corteTotal
  const transiciona = completa && p.estado === 'enviado_a_facturacion'
  const entrada: EntradaHistorialProyecto = {
    de: p.estado, a: transiciona ? 'facturado' : p.estado, por: uid, fecha: ahora,
    ...(nombre ? { por_nombre: nombre } : {}),
    motivo: `Factura ${factura.numero.trim()} registrada — ${factura.valor}` +
      (factura.corte_consecutivo ? ` · soportada por el corte ${factura.corte_consecutivo}` : '') +
      (factura.corte_id && corteTotal != null
        ? ` · Σ facturada contra el corte ${facturadoCorte} de ${corteTotal}` : '') +
      ` · Σ facturada ${total} de ${valorProyecto}` +
      (completa ? ' · FACTURACIÓN COMPLETA' : ' · facturación PARCIAL') +
      (sobrepasa ? ` · ⚠ LA SUMA SUPERA EL VALOR DEL PROYECTO — registrada con las dos cifras a la vista` : '') +
      (sobrepasaCorte ? ` · ⚠ LA Σ CONTRA EL CORTE SUPERA SU FACTURABLE — registrada con las dos cifras a la vista` : ''),
  }
  return {
    padre: {
      facturas, total_facturado: total, facturacion: null,
      ...(transiciona ? { estado: 'facturado' as const } : {}),
      historial: [...p.historial, entrada], fecha_actualizacion: ahora,
    },
    total, completa, sobrepasa, sobrepasaCorte, facturadoCorte,
  }
}

/** El HANDOFF con facturas parciales ya registradas: si la Σ ya está
 *  completa, el handoff aterriza DIRECTO en `facturado` (nadie va a
 *  registrar más — sin esto el proyecto quedaría varado en "por facturar"
 *  con la facturación completa). */
export const estadoHandoffConFacturas = (
  p: ProyectoFacturable & Pick<Proyecto, 'snapshot'>,
): 'enviado_a_facturacion' | 'facturado' =>
  facturacionCompletaDe(p) ? 'facturado' : 'enviado_a_facturacion'

/** Anular UNA factura de la lista (marcador + nota crédito, patrón giros).
 *  Si el proyecto estaba `facturado` y la Σ deja de ser completa, revierte a
 *  `enviado_a_facturacion` con traza (la correcta se registra como factura
 *  nueva). Bloqueos: pago del cliente encima (anular una factura cobrada es
 *  otro acto — borde declarado, igual que siempre). */
export function patchAnularFacturaDeLista(
  p: Pick<Proyecto, 'estado' | 'facturacion' | 'facturas' | 'snapshot' | 'pago_cliente' | 'historial'>,
  indice: number,
  motivo: string,
  notaCredito: string,
  uid: string,
  ahora: Timestamp,
  nombre?: string,
): {
  padre: {
    facturas: FacturaProyecto[]
    total_facturado: number
    facturacion: null
    estado?: 'enviado_a_facturacion'
    historial: EntradaHistorialProyecto[]
    fecha_actualizacion: Timestamp
  }
  total: number
} | null {
  if (!motivo.trim() || !notaCredito.trim()) return null
  if (p.pago_cliente) return null
  const lista = facturasDe(p)
  const f = lista[indice]
  if (!f || f.anulada) return null
  const facturas = lista.map((x, i) => i === indice
    ? { ...x, anulada: { fecha: ahora, por: uid, ...(nombre ? { por_nombre: nombre } : {}), motivo: motivo.trim(), nota_credito: notaCredito.trim() } }
    : x)
  const total = facturas.filter(x => !x.anulada).reduce((s, x) => s + (x.valor || 0), 0)
  const valorProyecto = p.snapshot?.valor_venta ?? 0
  const revierte = p.estado === 'facturado' && !(total > 0 && total >= valorProyecto)
  const entrada: EntradaHistorialProyecto = {
    de: p.estado, a: revierte ? 'enviado_a_facturacion' : p.estado, por: uid, fecha: ahora,
    ...(nombre ? { por_nombre: nombre } : {}),
    motivo: `Factura ${f.numero} ANULADA (nota crédito ${notaCredito.trim()}): ${motivo.trim()} — queda en la lista fuera de la suma · Σ facturada vigente ${total}` +
      (revierte ? ' · la facturación dejó de estar completa: el proyecto vuelve a Por facturar' : ''),
  }
  return {
    padre: {
      facturas, total_facturado: total, facturacion: null,
      ...(revierte ? { estado: 'enviado_a_facturacion' as const } : {}),
      historial: [...p.historial, entrada], fecha_actualizacion: ahora,
    },
    total,
  }
}

/** Validación de FORMATO del CUFE (08-oct, mismo caso FV 1807-1809): el
 *  registro es el ÚNICO punto donde un error de ese campo es detectable —
 *  después queda enterrado para siempre (no se edita en ningún camino).
 *  El CUFE de la DIAN (UBL 2.1, vigente desde 2019) es un SHA-384 en
 *  hexadecimal: 96 caracteres [0-9a-f]. ADVERTENCIA, NUNCA BLOQUEO — puede
 *  haber variantes que no conocemos (CUDE, documentos equivalentes), y una
 *  advertencia ignorada a sabiendas es mejor que un registro imposible.
 *  Devuelve el texto del aviso, o null si el formato es el esperado (o el
 *  campo viene vacío — el CUFE es opcional). */
export function avisoFormatoCufe(cufe: string): string | null {
  const c = cufe.trim()
  if (!c) return null
  if (/^[0-9a-fA-F]{96}$/.test(c)) return null
  if (/[^0-9a-fA-F]/.test(c)) {
    return `El CUFE de la DIAN es hexadecimal (solo 0-9 y a-f) y lo pegado trae otros caracteres — verifica que sea el CUFE y no otro código de la factura.`
  }
  return `El CUFE de la DIAN tiene 96 caracteres y lo pegado trae ${c.length} — ¿se copió incompleto? Verifica contra la factura electrónica antes de registrar.`
}

/** Antigüedad en "Por facturar" (agregado 08-oct — la capa 1 del caso: un
 *  proyecto de julio esperando factura en octubre no es un pendiente, es
 *  una SEÑAL; el panel sirvió la trampa ofreciéndolos durante meses).
 *  Cuenta desde el handoff (la entrada del historial a
 *  enviado_a_facturacion); fallback defensivo a fecha_actualizacion.
 *  UMBRAL = 30 días: un ciclo de facturación mensual — SUPUESTO NOMBRADO,
 *  se ajusta con el uso (patrón pendientes del acta). */
export const UMBRAL_POR_FACTURAR_DIAS = 30

export function diasEnPorFacturar(
  p: Pick<Proyecto, 'estado' | 'historial' | 'fecha_actualizacion'>,
): number | null {
  if (p.estado !== 'enviado_a_facturacion') return null
  const entrada = [...p.historial].reverse().find(h => h.a === 'enviado_a_facturacion')
  const desde = entrada?.fecha?.toMillis?.() ?? p.fecha_actualizacion?.toMillis?.()
  if (!desde) return null
  return Math.floor((Date.now() - desde) / 86_400_000)
}

/** Entradas del historial que son ajustes de ejecución pendientes de
 *  reconocer (Hotfix 23-jul los marca con este texto en el motivo). */
export const esAjusteEnEjecucion = (motivo: string): boolean =>
  motivo.includes('AJUSTE en ejecución')

/** Atribución del ORIGEN de la diferencia para el sello del documento y la
 *  UI. La `diferencia` numérica son SOLO las compras (los ajustes de mano de
 *  obra ya viven dentro del valor vigente con su traza) — el sello no debe
 *  decir "por compras/reembolsos" cuando además (o solo) hubo un ajuste. */
export const origenDiferenciaLiquidacion = (
  diferenciaCompras: number, numAjustes: number,
): 'igual' | 'compras' | 'ajustes' | 'compras_y_ajustes' => {
  if (diferenciaCompras === 0 && numAjustes === 0) return 'igual'
  if (diferenciaCompras !== 0 && numAjustes > 0) return 'compras_y_ajustes'
  return diferenciaCompras !== 0 ? 'compras' : 'ajustes'
}

// ── Bandeja "Gestión Administrativa" (23-jul-2026) ───────────────────────────
//
// Gerencia ve TODO su ciclo en un solo lugar: los 7 momentos donde actúa (o
// consulta). Los estados intermedios de EJECUCIÓN (anticipo_girado …
// soporte_recibido) son del área de proyectos y NO aparecen en su bandeja.

export const SECCIONES_ADMINISTRATIVA = [
  { clave: 'por_aprobar', etiqueta: 'Por aprobar', estado: 'preliquidacion_definida' },
  { clave: 'por_anticipo', etiqueta: 'Por girar anticipo', estado: 'preliquidacion_aprobada' },
  { clave: 'por_facturar', etiqueta: 'Por facturar', estado: 'enviado_a_facturacion' },
  { clave: 'por_cobrar', etiqueta: 'Por cobrar', estado: 'facturado' },
  { clave: 'por_liquidar', etiqueta: 'Por liquidar', estado: 'pagado_cliente' },
  { clave: 'por_cerrar', etiqueta: 'Por cerrar', estado: 'liquidado_contratista' },
  { clave: 'cerrados', etiqueta: 'Cerrados / Histórico', estado: 'cerrado' },
  // Cierre anticipado (28-sep): informativa — un cancelado con incurrido > 0
  // espera la liquidación de sus asignaciones (cancelada → liquidada, en la
  // ficha); sin incurrido es histórico puro. Fuera de "Todo el ciclo".
  { clave: 'cancelados', etiqueta: 'Cancelados', estado: 'cancelado' },
] as const satisfies readonly { clave: string; etiqueta: string; estado: EstadoProyecto }[]

export const enBandejaAdministrativa = (estado: EstadoProyecto): boolean =>
  SECCIONES_ADMINISTRATIVA.some(s => s.estado === estado)

// P2-2 (SB4): en un proyecto MIGRADO las preliquidaciones viven POR
// ASIGNACIÓN — "por aprobar"/"por girar" se cuentan del resumen denormalizado
// (una query, cero índices nuevos). El estado del proyecto ya no pasa por los
// estados económicos, así que la bandeja suma estas vías a las de estado.
export const asignacionesPorAprobar = (p: Pick<Proyecto, 'resumen_asignaciones'>): number =>
  p.resumen_asignaciones?.por_estado?.preliquidacion_definida ?? 0
export const asignacionesPorGirar = (p: Pick<Proyecto, 'resumen_asignaciones'>): number =>
  p.resumen_asignaciones?.por_estado?.preliquidacion_aprobada ?? 0
/** 17-sep (barrido post-P2-2, arreglo #1): asignaciones VIVAS aún sin
 *  liquidar — la acción de "Por liquidar" en migrados vive POR ASIGNACIÓN en
 *  la ficha (patrón PorAprobar/PorGirar; el modal del padre quedó solo-legacy).
 *  Nota: una cancelada CON incurrido también se liquida en la ficha pero acá
 *  se resta (el resumen no distingue incurrido) — el enlace sale igual por
 *  estado del proyecto, solo sin contador exacto en ese borde. */
export const asignacionesPorLiquidar = (p: Pick<Proyecto, 'resumen_asignaciones'>): number => {
  const r = p.resumen_asignaciones
  if (!r) return 0
  return Math.max(0, (r.total ?? 0) - (r.por_estado?.liquidada ?? 0) - (r.por_estado?.cancelada ?? 0))
}

// ── Mapa proactivo (23-jul): "En camino" — lo que AÚN no le toca a gerencia ──
//
// Proyectos vivos en preparación/ejecución (territorio de proyectos): se
// muestran INFORMATIVOS en la bandeja para que el panel narre TODO el
// pipeline desde la óptica de gerencia — sin botones (aún no le toca).

export const ESTADOS_EN_CAMINO_ADMINISTRATIVA = [
  'creado', 'contratista_asignado', 'permisos_en_tramite', 'anticipo_girado',
  'en_ejecucion', 'ejecutado', 'entregado_cliente', 'soporte_recibido',
] as const satisfies readonly EstadoProyecto[]

export const enCaminoAdministrativa = (estado: EstadoProyecto): boolean =>
  (ESTADOS_EN_CAMINO_ADMINISTRATIVA as readonly string[]).includes(estado)

/** Etiqueta de etapa / qué espera — lenguaje de la bandeja, no del ciclo. */
export const ETIQUETA_EN_CAMINO: Record<(typeof ESTADOS_EN_CAMINO_ADMINISTRATIVA)[number], string> = {
  creado: 'Creado · pendiente de asignar contratista',
  contratista_asignado: 'Contratista asignado · pendiente de permisos',
  permisos_en_tramite: 'Permisos en trámite · pendiente de preliquidación',
  anticipo_girado: 'Anticipo girado · pendiente de iniciar ejecución',
  en_ejecucion: 'En ejecución',
  ejecutado: 'Ejecutado · pendiente de entrega al cliente',
  entregado_cliente: 'Entregado · pendiente de soporte del cliente',
  soporte_recibido: 'Soporte recibido · pendiente de enviar a facturación',
}

/** Resumen NARRATIVO de la bandeja (una línea): qué hay por hacer ahora y
 *  qué viene. Con todo en cero: "Todo al día · N en camino." */
export function narrativaAdministrativa(conteo: Record<string, number>, enCamino: number): string {
  // 'cerrados' y 'cancelados' (28-sep) son históricas/informativas — la
  // narrativa cuenta SOLO las colas donde gerencia actúa.
  const acciones = SECCIONES_ADMINISTRATIVA.filter(s => s.clave !== 'cerrados' && s.clave !== 'cancelados')
  const total = acciones.reduce((sum, a) => sum + (conteo[a.clave] ?? 0), 0)
  if (total === 0) return `Todo al día · ${enCamino} en camino.`
  const partes = acciones.map(a => `${conteo[a.clave] ?? 0} ${a.etiqueta.toLowerCase()}`)
  return `Por hacer ahora: ${partes.join(' · ')}. En camino: ${enCamino}.`
}

// ── Cierre del proyecto (Administrativa · Bloque final, 23-jul-2026) ─────────
//
// Último paso del ciclo: tras liquidar al contratista, gerencia formaliza el
// cierre. Un proyecto `cerrado` es SOLO LECTURA (UI y reglas: inmutable).

export interface CierreProyecto {
  fecha: Timestamp
  cerrado_por: string
  /** Notas de cierre / lecciones aprendidas (opcional — buen gesto ISO). */
  notas?: string
}

/** ¿Cerrable en este estado? Solo tras liquidar al contratista. */
export const puedeCerrarseEn = (estado: EstadoProyecto): boolean =>
  estado === 'liquidado_contratista'

/** Resumen de COMPLETITUD del cierre (informativo, no bloquea): qué evidencia
 *  del ciclo quedó capturada. La satisfacción del cliente pendiente se
 *  ofrece capturar — jamás bloquea el cierre. */
export const completitudCierre = (
  p: Pick<Proyecto, 'facturacion' | 'facturas' | 'pago_cliente' | 'liquidacion' | 'evaluacion_contratista' | 'evaluacion_cliente'>
    & Partial<Pick<Proyecto, 'estado' | 'resumen_asignaciones' | 'snapshot'>>,
): { clave: string; etiqueta: string; ok: boolean }[] => [
  // Parcial (07-nov): el cierre exige facturación COMPLETA, no "una factura".
  // Legacy singular (sin lista): la vigente era el total — sin reinterpretar.
  { clave: 'facturacion', etiqueta: 'Facturación completa',
    ok: p.facturas
      ? (p.snapshot ? facturacionCompletaDe(p as Pick<Proyecto, 'facturas' | 'facturacion' | 'snapshot'>) : totalFacturadoDe(p) > 0)
      : !!p.facturacion },
  { clave: 'pago_cliente', etiqueta: 'Pago del cliente registrado', ok: !!p.pago_cliente },
  // P2-2/07-sep: en el camino POR ASIGNACIÓN la liquidación vive en los
  // sub-docs y el padre NO tiene `liquidacion` — pero llegar a
  // `liquidado_contratista` (el puente solo lo fija con TODAS liquidadas y
  // la regla exige el gate SST) ES el hecho "contratista liquidado". Sin el
  // estado, el resumen decía "pendiente" sobre un hecho consumado (E2E
  // Tesoro III — otro consumidor que leía el modelo viejo como dato).
  { clave: 'liquidacion', etiqueta: 'Contratista liquidado',
    ok: !!p.liquidacion || p.estado === 'liquidado_contratista' || p.estado === 'cerrado' },
  // 21-sep (3a): por asignación el hito exige TODOS los contratistas
  // evaluados (contadores del resumen — más fuerte que el singular: la
  // evidencia completa o pendiente, sin medias tintas; decisión Giovanny).
  { clave: 'evaluacion_contratista', etiqueta: 'Evaluación del contratista',
    ok: !!p.evaluacion_contratista
      || ((p.resumen_asignaciones?.contratistas_evaluables ?? 0) > 0
          && (p.resumen_asignaciones?.contratistas_evaluados ?? 0) >= p.resumen_asignaciones!.contratistas_evaluables!) },
  { clave: 'evaluacion_cliente', etiqueta: 'Satisfacción del cliente', ok: !!p.evaluacion_cliente },
]

// ── Gate SST (Administrativa · Bloque 3a, 23-jul-2026) ───────────────────────
//
// Antes de LIQUIDAR (pagar el saldo al contratista), SST confirma que el
// contratista está "al día en formatos" de esa obra. El criterio de "al día"
// es MANUAL de SST (no se cablea). Gate NO esquivable: la regla de Firestore
// (escrita para el Bloque 3b) impide pasar a `liquidado_contratista` sin
// `sst_gate.estado == 'al_dia'`.

export const ESTADOS_SST_GATE = ['pendiente', 'al_dia', 'con_novedad'] as const
export type EstadoSstGate = (typeof ESTADOS_SST_GATE)[number]

export const SST_GATE_LABEL: Record<EstadoSstGate, string> = {
  pendiente: 'Pendiente de SST',
  al_dia: 'Al día (SST)',
  con_novedad: 'Con novedad (SST)',
}
export const SST_GATE_COLOR: Record<EstadoSstGate, string> = {
  pendiente: 'bg-gray-100 text-gray-600',
  al_dia: 'bg-emerald-100 text-emerald-800',
  con_novedad: 'bg-red-100 text-red-700',
}

/** Origen del aval del gate: 'app' = SST revisó los formularios en la app
 *  (flujo de siempre; ausente se lee como 'app'); 'fisico' = el cliente exigió
 *  los formatos en papel y Gestión Integral registra la CUSTODIA del archivo
 *  físico + su declaración (ver `avalFisico.ts`). Los formatos NO se escanean. */
export type OrigenAvalSst = 'app' | 'fisico'

/** Registro de custodia del aval FÍSICO (sst_gate.fisico). Solo lo escribe
 *  gestion_integral y la regla de Firestore exige todo lo obligatorio — sin
 *  custodia y declaración no hay aval. Se COPIA a la entrada de `historial`
 *  (traza que sobrevive si otro avalista sobrescribe el gate después). */
export interface AvalFisicoSst {
  responsable_archivo: string       // quién custodia el archivo físico
  ubicacion: string                 // dónde está archivado
  fecha_formatos: Timestamp         // fecha de los formatos físicos
  tipos_formato: string[]           // claves de TIPO_LABELS y/o 'otro'
  formato_otro?: string             // obligatorio si tipos_formato incluye 'otro'
  motivo: string                    // por qué fue físico (ej. exigencia del cliente)
  declaracion: true                 // "originales archivados y disponibles para auditoría" — la regla exige true
  declaracion_version: string       // versión del texto aceptado (ej. 'SST-FIS-v1') — ver avalFisico.ts
  declaracion_email: string         // correo de quien declara — la regla exige == request.auth.token.email (autenticado, no tecleado)
  registrado_por: string            // uid — la regla exige == request.auth.uid
  fecha_registro: Timestamp         // la regla exige == request.time
}

export interface SstGateProyecto {
  estado: EstadoSstGate
  verificado_por: string
  fecha: Timestamp
  observacion?: string         // obligatoria cuando hay novedad
  /** Ausente = 'app' (todos los avales históricos). */
  origen?: OrigenAvalSst
  /** Presente solo si origen === 'fisico'. */
  fisico?: AvalFisicoSst
}

/** Estado efectivo del gate (ausente = pendiente). Opera sobre cualquier
 *  portador del gate — hoy, la proyección `verificaciones_sst`. */
export const estadoSstGate = (p: { sst_gate?: SstGateProyecto }): EstadoSstGate =>
  p.sst_gate?.estado ?? 'pendiente'

/** ¿SST avaló? — condición para liquidar al contratista (Bloque 3b). */
export const sstGateAlDia = (p: { sst_gate?: SstGateProyecto }): boolean =>
  estadoSstGate(p) === 'al_dia'

/** Cola de verificación SST: proyectos ejecutados que ya están en el tramo
 *  administrativo previo a la liquidación. */
export const enColaVerificacionSst = (estado: EstadoProyecto): boolean =>
  estado === 'facturado' || estado === 'pagado_cliente'

/** 07-sep — el predicado del BADGE de la cola de verificación (hallazgo
 *  Tesoro III: 7 proyectos esperaron 6 semanas sin que nadie se enterara —
 *  la cola nació sin señal). Pendiente = en cola Y sin aval al día. */
export const pendientesVerificacionDe = (
  vs: { estado: EstadoProyecto; sst_gate?: SstGateProyecto; migrada_a?: string[]; activa?: boolean }[],
): number =>
  // 08-nov: los docs legacy congelados (`migrada_a`) y los de contratista sin
  // asignación viva (`activa === false`) NO cuentan — antes cada proyecto se
  // contaba dos veces (doc viejo + doc nuevo).
  vs.filter(v => v.migrada_a == null && v.activa !== false
    && enColaVerificacionSst(v.estado) && !sstGateAlDia(v)).length

/** ¿El proyecto pertenece a la bandeja de Facturación y Pagos? (desde el
 *  handoff en adelante — territorio del módulo administrativo). */
export const enBandejaFacturacion = (estado: EstadoProyecto): boolean => {
  const i = idxRiel(estado)
  return i >= 0 && i >= ESTADOS_PROYECTO.indexOf('enviado_a_facturacion')
}

export const ANTICIPO_PCT_DEFAULT = 50

// Derivados (puros — precisión completa; el recorte a 2 decimales es solo de render)
/** Venta ANTES de IVA — la ÚNICA base válida de utilidad y margen (corrección
 *  01-dic-2026: la venta del snapshot es el total CON IVA, y restarle un costo
 *  sin IVA contaba la plata de la DIAN como utilidad de NEG — en el caso
 *  oráculo PRY-2026-059, 35,1% en vez del 22,78% real).
 *  - Versión de cotización → totales.total − totales.iva (sirve para
 *    iva_pleno Y para AIU, donde el IVA va solo sobre la U — y respeta
 *    descuentos, porque ambos componentes ya los traen).
 *  - Snapshot → el valor_venta_antes_iva congelado, o null si es histórico
 *    (el caller la deriva de la versión, inmutable; jamás se adivina). */
export function ventaAntesIvaDe(
  x: Pick<VersionCotizacion, 'totales'> | Pick<SnapshotProyecto, 'valor_venta' | 'valor_venta_antes_iva'> | undefined,
): number | null {
  if (!x) return null   // doc malformado sin snapshot — defensivo, como la bandeja
  if ('totales' in x && x.totales) return x.totales.total - x.totales.iva
  const s = x as Pick<SnapshotProyecto, 'valor_venta_antes_iva'>
  return s.valor_venta_antes_iva ?? null
}

/** Base de margen de la preliquidación del PADRE: la venta antes de IVA
 *  congelada, con fallback DOCUMENTADO al valor_venta histórico (con IVA)
 *  cuando no hay ni campo ni versión a mano — los registros viejos no se
 *  reescriben y sus pantallas derivan la base de la versión (inmutable). */
const ventaBasePreliq = (p: Pick<PreliquidacionProyecto, 'valor_venta' | 'valor_venta_antes_iva'>) =>
  p.valor_venta_antes_iva ?? p.valor_venta

export const utilidadDe = (p: Pick<PreliquidacionProyecto, 'valor_venta' | 'valor_contratista' | 'valor_venta_antes_iva'>) =>
  ventaBasePreliq(p) - p.valor_contratista

/** Costo PRESUPUESTADO total según la modalidad (24-jul) — línea base del
 *  indicador ISO #3 y de la utilidad esperada: mano de obra + materiales NEG
 *  si la modalidad es 'solo_mano_obra'. Históricos (sin modalidad) =
 *  'todo_costo', donde la mano de obra ES el costo completo. */
export const costoPresupuestadoDe = (
  p: Pick<PreliquidacionProyecto, 'valor_contratista' | 'modalidad_contratista' | 'valor_materiales'>,
): number =>
  p.valor_contratista + (modalidadDe(p) === 'solo_mano_obra' ? (p.valor_materiales ?? 0) : 0)

/** ¿El proyecto alcanzó la ejecución completa? Gate ISO del indicador #3
 *  (decisión de Giovanny 02-ago): el cumplimiento presupuestal se evalúa
 *  desde 'ejecutado' — antes, comparar ejecutado vs presupuesto no significa
 *  nada. PENDIENTE EXTERNO: reflejar el gate en la Caracterización v02 con
 *  aval de Ingrid (GI). */
export const alcanzoEjecutado = (estado: EstadoProyecto): boolean =>
  idxRiel(estado) >= ESTADOS_PROYECTO.indexOf('ejecutado')

/** Costo ejecutado real (C3 — DERIVADO): null si el proyecto no alcanzó
 *  'ejecutado' (no entra al indicador); el manual histórico GANA siempre
 *  (era el costo real TOTAL — sumarle compras duplicaría; no se reescribe
 *  el pasado); si no, tres componentes: mano de obra pactada + compras
 *  reales agregadas por la CF (compras_proyecto.compras_ejecutadas_total,
 *  de OCs compradas + compras menores) + reembolsos al contratista (C4,
 *  03-ago) — el array VIVO `compras_reembolsos` de la raíz del proyecto
 *  (capturado por los gestores durante la ejecución; tras liquidar el
 *  contratista queda congelado e idéntico al snapshot de la liquidación,
 *  así que seguir leyéndolo de la raíz no cambia nada post-cierre). Las
 *  líneas de OCs/menores (compra NEG) y las de reembolsos (compra del
 *  contratista que NEG le reconoce) son DISJUNTAS por diseño — sin riesgo
 *  de doble conteo. */
export function costoEjecutadoDe(
  p: Pick<Proyecto, 'estado' | 'preliquidacion' | 'compras_reembolsos' | 'resumen_asignaciones'>,
  comprasEjecutadasTotal: number,
): number | null {
  if (!alcanzoEjecutado(p.estado)) return null
  // P2-2: proyecto migrado → el componente de contratistas sale del RESUMEN
  // (Σ mano de obra + reembolsos de las asignaciones vivas); el manual
  // histórico sigue GANANDO íntegro (semántica C3 conservada).
  const r = p.resumen_asignaciones
  if (r) {
    if (r.total === 0) return null
    if (r.costo_ejecutado_manual > 0) return r.costo_ejecutado_manual
    return r.costo_contratistas + comprasEjecutadasTotal
  }
  // Vía LEGACY (pre-migración — lectura dual a nivel de campos del padre):
  const pre = p.preliquidacion
  if (!pre) return null
  if ((pre.costo_ejecutado ?? 0) > 0) return pre.costo_ejecutado!
  return pre.valor_contratista + comprasEjecutadasTotal + totalComprasReembolsos(p.compras_reembolsos)
}

/** P2-2 — costo PRESUPUESTADO del proyecto: resumen (Σ asignaciones vivas por
 *  modalidad) con vía legacy al campo del padre. */
export function costoPresupuestadoProyectoDe(
  p: Pick<Proyecto, 'preliquidacion' | 'resumen_asignaciones'>,
): number {
  const r = p.resumen_asignaciones
  if (r) return r.costo_presupuestado
  return p.preliquidacion ? costoPresupuestadoDe(p.preliquidacion) : 0
}

/** Utilidad esperada REAL (24-jul) = venta − costo presupuestado total.
 *  NO alimenta la palanca margen↔valor: esa conserva utilidadDe/margenPctDe
 *  (margen sobre el contratista, convención APU). */
export const utilidadEsperadaDe = (
  p: Pick<PreliquidacionProyecto, 'valor_venta' | 'valor_contratista' | 'modalidad_contratista' | 'valor_materiales' | 'valor_venta_antes_iva'>,
): number => ventaBasePreliq(p) - costoPresupuestadoDe(p)
export const margenEsperadoPctDe = (
  p: Pick<PreliquidacionProyecto, 'valor_venta' | 'valor_contratista' | 'modalidad_contratista' | 'valor_materiales' | 'valor_venta_antes_iva'>,
): number => (ventaBasePreliq(p) > 0 ? (utilidadEsperadaDe(p) / ventaBasePreliq(p)) * 100 : 0)
export const margenPctDe = (p: Pick<PreliquidacionProyecto, 'valor_venta' | 'valor_contratista' | 'valor_venta_antes_iva'>) =>
  ventaBasePreliq(p) > 0 ? (utilidadDe(p) / ventaBasePreliq(p)) * 100 : 0
/** Campos de una preliquidación (padre o asignación) que fijan lo que se le
 *  RECONOCE al contratista. */
export type PreReconocido = Pick<PreliquidacionProyecto, 'valor_contratista' | 'anticipo_pct' | 'modalidad_factura' | 'desglose_factura'>

/** Anticipo pactado = % sobre el TOTAL CON IVA (02-dic). En sin_iva y en todo
 *  histórico sin modalidad es valor_contratista × % — el número de siempre.
 *  null si el desglose no se puede derivar (la UI muestra «—», nunca 0). */
export const anticipoValorDe = (p: PreReconocido): number | null => {
  const total = totalConIvaDe(p)
  return total === null ? null : total * (p.anticipo_pct / 100)
}
/** Palanca de margen tipo APU (misma convención del cotizador: margen = %
 *  de utilidad sobre el precio): contratista = venta × (1 − margen/100).
 *  Inversa de margenPctDe. 01-dic: el caller pasa la venta ANTES de IVA
 *  (ventaAntesIvaDe) — con la venta con IVA el margen derivado quedaba
 *  inflado con la plata de la DIAN. */
export const contratistaDesdeMargen = (ventaAntesIva: number, margenPct: number) =>
  ventaAntesIva * (1 - margenPct / 100)

/** Clave ESTABLE de un ítem del alcance para las observaciones: instancia_id
 *  (F1.5.2+); fallback a código o al índice dentro del snapshot congelado
 *  (versiones previas sin instancia_id). El snapshot es inmutable → el índice
 *  es estable. */
export const claveItemAlcance = (it: { instancia_id?: string; codigo?: string }, idx: number) =>
  it.instancia_id ?? (it.codigo?.trim() ? `cod:${it.codigo.trim()}:${idx}` : `idx:${idx}`)
/** Saldo pactado = total con IVA − anticipo pactado (null sin desglose). */
export const saldoValorDe = (p: PreReconocido): number | null => {
  const total = totalConIvaDe(p)
  const ant = anticipoValorDe(p)
  return total === null || ant === null ? null : total - ant
}

// ── Corrección de preliquidación (Bloque 4 — ISO 7.5, cambios controlados) ──

/** Diferencia entre la preliquidación vigente y la corrección propuesta. */
export interface CambioPreliquidacion {
  campo: 'valor_contratista' | 'anticipo_pct'
  antes: number
  despues: number
}

/** Solo los campos corregibles; vacío = sin cambios (no se persiste nada). */
export function cambiosPreliquidacion(
  antes: Pick<PreliquidacionProyecto, 'valor_contratista' | 'anticipo_pct'>,
  despues: { valor_contratista: number; anticipo_pct: number },
): CambioPreliquidacion[] {
  const out: CambioPreliquidacion[] = []
  if (antes.valor_contratista !== despues.valor_contratista)
    out.push({ campo: 'valor_contratista', antes: antes.valor_contratista, despues: despues.valor_contratista })
  if (antes.anticipo_pct !== despues.anticipo_pct)
    out.push({ campo: 'anticipo_pct', antes: antes.anticipo_pct, despues: despues.anticipo_pct })
  return out
}

/** ¿En este estado se puede corregir la preliquidación? Desde que existe
 *  (definida) hasta el handoff a facturación inclusive — el caso real del
 *  piloto: el error se descubre al digitar el costo REAL, que ocurre al
 *  cierre de la ejecución (Hotfix 23-jul). Desde `facturado` es territorio
 *  administrativo y la corrección del contratista se verá allí si el área
 *  la pide. */
export const puedeCorregirPreliquidacionEn = (estado: EstadoProyecto): boolean => {
  const i = idxRiel(estado)
  return i >= ESTADOS_PROYECTO.indexOf('preliquidacion_definida') &&
         i <= ESTADOS_PROYECTO.indexOf('enviado_a_facturacion')
}

/** ¿Corregir desde este estado obliga a revertir el ESTADO a
 *  `preliquidacion_definida` y re-aprobar? Solo aprobada/anticipo_girado
 *  (aún no hay ejecución que perder) — comportamiento del Bloque 4. */
export const correccionRevierteAprobacion = (estado: EstadoProyecto): boolean =>
  estado === 'preliquidacion_aprobada' || estado === 'anticipo_girado'

/** ¿La corrección desde este estado es un AJUSTE EN EJECUCIÓN? (tramo
 *  en_ejecucion…enviado_a_facturacion): pura trazabilidad — actualiza valores
 *  con motivo, marca `ajuste_pendiente_liquidacion`, NO retira la aprobación
 *  original (siguió siendo válida para el anticipo), NO exige re-aprobación y
 *  NUNCA frena el avance del proyecto. La reconciliación es de Gerencia
 *  Administrativa en la LIQUIDACIÓN (Bloque 3 del módulo administrativo). */
export const correccionEsAjusteEnEjecucion = (estado: EstadoProyecto): boolean => {
  const i = idxRiel(estado)
  return i >= ESTADOS_PROYECTO.indexOf('en_ejecucion') &&
         i <= ESTADOS_PROYECTO.indexOf('enviado_a_facturacion')
}


/** Saldo REAL contra entrega: si ya se giró anticipo, el saldo se calcula
 *  contra el valor GIRADO (hecho consumado) — una corrección del valor del
 *  contratista no descuadra el giro ya registrado. Sin giro, usa el %. */
export const saldoRealDe = (
  p: PreReconocido & Pick<PreliquidacionProyecto, 'anticipo'>,
): number | null => {
  const total = totalConIvaDe(p)
  const ant = p.anticipo?.valor ?? anticipoValorDe(p)
  return total === null || ant === null ? null : total - ant
}

// ── Ejecución / entrega / soporte del cliente / handoff (F2.1.d) ──
//
// Registro SIMPLE (MVP) de la ejecución con evidencia fotográfica; el avance
// por actividad y el informe fotográfico automático son futuros (F2.3).
// El flujo de Proyectos termina en 'enviado_a_facturacion': facturar, cobrar
// y pagar el saldo del contratista es del módulo futuro de Administrativa.

export interface FotoEvidencia {
  url: string
  nombre: string
}

export interface EjecucionProyecto {
  fecha_inicio: Timestamp
  iniciada_por: string
  fecha_ejecutado?: Timestamp
  ejecutado_por?: string
  nota?: string
  fotos?: FotoEvidencia[]        // evidencia fotográfica del "ejecutado"
}

export interface EntregaProyecto {
  fecha: Timestamp               // fecha de entrega al cliente
  nota?: string
  registrada_por: string
  /** Indicador ISO 2 (características técnicas y calidad): calificación
   *  1–5 del cumplimiento técnico del proyecto, capturada en el acta de
   *  entrega. Meta: ≥4 en ≥90 % de los proyectos. */
  calificacion_calidad?: number
}

// ── Panel SIGP (ISO 9.1 — seguimiento y medición) ──

/** Indicador ISO 1 (cumplimiento del plan): plan de actividades del proyecto
 *  con flag de ejecución. Se siembra desde snapshot.alcance al abrir la
 *  ejecución; el indicador = ejecutadas/programadas × 100. */
export interface ActividadPlan {
  nombre: string
  ejecutada: boolean
}

/** Indicador ISO 4 (satisfacción del cliente): encuesta simple al cierre. */
export interface EvaluacionCliente {
  satisfaccion: number           // entero 1–5; meta: ≥4 en ≥90 %
  fecha: Timestamp
  por: string                    // uid de quien registró la encuesta
  nota?: string
}

export const TIPOS_SOPORTE = ['orden_pago', 'orden_compra', 'liquidacion'] as const
export type TipoSoporte = (typeof TIPOS_SOPORTE)[number]

export const TIPO_SOPORTE_LABEL: Record<TipoSoporte, string> = {
  orden_pago: 'Orden de pago',
  orden_compra: 'Orden de compra',
  liquidacion: 'Liquidación',
}

/** Soporte que emite el CLIENTE tras la entrega — la base del handoff a
 *  facturación. `concuerda` = verificación de Proyectos de que el soporte
 *  coincide con lo ejecutado (obligatoria para avanzar). */
export interface SoporteCliente {
  tipo: TipoSoporte
  numero: string
  fecha: Timestamp
  adjunto_url?: string
  adjunto_nombre?: string
  concuerda: boolean
  nota?: string
  registrado_por: string
}

// ── Entregables IHS (F2.3 ligero) — solo proyectos preventivos ──
//
// Los 3 formatos los diligencia el equipo en los ARCHIVOS DEL CLIENTE y se
// suben a la plataforma del cliente. El panel solo TRAZA que se cargaron —
// sin capturar datos ni generar los Excel (evita saturar el panel y la
// doble digitación). Los 3 son requisito para registrar la ENTREGA del
// proyecto preventivo. Desde la tanda 5 · #5 el adjunto es la CONSTANCIA
// del cargue, no la copia del archivo (ver principio abajo).

export const ENTREGABLES_IHS = [
  { key: 'inventario_antenas', label: 'Inventario de antenas' },
  { key: 'linea_vida', label: 'Estado de línea de vida' },
  { key: 'torque', label: 'Torque de torre' },
] as const

export type EntregableIhsKey = (typeof ENTREGABLES_IHS)[number]['key']

// PRINCIPIO (tanda 5 · #5, CLAUDE.md §5.10 — cuarta aparición del patrón:
// FAD de Claro, actas ANS, documentación de trabajadores, y estos
// entregables): NO duplicar el sistema de registro del cliente. El cliente
// es el custodio del documento (se sube a SU plataforma); aquí se guarda la
// CONSTANCIA de haberlo cargado (un pantallazo alcanza) — no una segunda
// copia que envejece y se desincroniza. Auditable: fecha + quién + periodo.
// Entregables históricos con el Excel adjunto siguen válidos tal cual.
export interface EntregableIhs {
  estado: 'pendiente' | 'diligenciado'
  /** Constancia del cargue en la plataforma del cliente (pantallazo/PDF).
   *  En registros pre-tanda-5 era la copia del Excel — sigue válida. */
  adjunto_url?: string
  adjunto_nombre?: string
  fecha?: Timestamp            // cuándo se diligenció
  /** Periodo al que corresponde el cargue (YYYY-MM). Obligatorio al
   *  diligenciar desde la tanda 5; ausente en históricos. */
  periodo?: string
  nota?: string
  por?: string                 // uid
}

/** Guard del diligenciamiento (tanda 5 · #5): constancia + fecha + periodo,
 *  los tres obligatorios. Mismo predicado en el botón y en guardar(). */
export const puedeDiligenciarEntregable = (d: { tieneArchivo: boolean; fecha: string; periodo: string }): boolean =>
  d.tieneArchivo && d.fecha.trim() !== '' && d.periodo.trim() !== ''

/** Entregables IHS que faltan (labels) — [] cuando está 3/3. */
export const entregablesIhsFaltantes = (
  p: Pick<Proyecto, 'origen' | 'entregables_ihs'>,
): string[] =>
  p.origen !== 'preventivo'
    ? []
    : ENTREGABLES_IHS
        .filter(e => p.entregables_ihs?.[e.key]?.estado !== 'diligenciado')
        .map(e => e.label)

export const entregablesIhsCompletos = (p: Pick<Proyecto, 'origen' | 'entregables_ihs'>) =>
  entregablesIhsFaltantes(p).length === 0

// ── Evaluación del contratista (F2.1.d — simple, ISO; extensible por GI) ──

export const CRITERIOS_EVALUACION = [
  { key: 'calidad', label: 'Calidad de los trabajos' },
  { key: 'cumplimiento', label: 'Cumplimiento de plazos' },
  { key: 'sst', label: 'SST / seguridad' },
  { key: 'documentacion', label: 'Documentación' },
] as const

export type CriterioEvaluacion = (typeof CRITERIOS_EVALUACION)[number]['key']

export interface EvaluacionContratista {
  criterios: Record<CriterioEvaluacion, number>   // puntaje 1–5 por criterio
  promedio: number                                // derivado, se guarda para reportes
  comentario?: string
  evaluado_por: string
  fecha: Timestamp
}

export const esPuntajeValido = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5

export const promedioEvaluacion = (criterios: Record<CriterioEvaluacion, number>): number =>
  CRITERIOS_EVALUACION.reduce((s, c) => s + (criterios[c.key] ?? 0), 0) / CRITERIOS_EVALUACION.length

// ── Documento ──

export interface EntradaHistorialProyecto {
  de?: EstadoProyecto          // ausente en la entrada de nacimiento
  a: EstadoProyecto
  /** uid del autor, o 'sistema' (entradas de CF: nacimiento, cambio de
   *  alcance). NOTA DOCUMENTADA (19-oct-2026): los escritores del cliente
   *  usan `user?.uid ?? ''` — el fallback '' jamás se ha materializado
   *  (censo de prod: 604/604 entradas con autor; las rutas exigen sesión)
   *  y SE DEJA COMO ESTÁ a propósito: cambiarlo no mejora ningún dato
   *  existente y solo agrega riesgo a un camino que funciona. */
  por: string
  /** Nombre del autor DENORMALIZADO al escribir (19-oct, patrón Tareas):
   *  lo que era cierto en el momento del acto — si la persona cambia de
   *  nombre en `users`, el historial viejo no se reescribe solo (mismo
   *  criterio de los snapshots). Entradas anteriores no lo traen y la UI
   *  las resuelve por uid (utils/sigp/autoria.ts). */
  por_nombre?: string
  fecha: Timestamp
  motivo?: string
}

/** Resumen del alcance por grupo (actividad o capítulo) de la versión aprobada. */
export interface AlcanceGrupo {
  grupo: string
  items: number
  subtotal: number             // antes de impuestos (Σ = costos directos)
}

/** ÍTEM del alcance congelado (bloque átomo-ítem, 29-sep): el átomo asignable
 *  baja del grupo al ítem — un grupo con varios estudios puede repartirse
 *  entre contratistas SIN perder de vista la plata no asignada. La `clave` se
 *  MATERIALIZA al construir el snapshot con `claveItemAlcance` (instancia_id
 *  en la práctica: 0 ítems sin él en prod, censo 29-sep; el fallback por
 *  índice queda CONGELADO acá y ya no depende de reordenamientos futuros).
 *  Un ítem individual JAMÁS se reparte entre dos contratistas (confirmado
 *  por Giovanny) — el invariante de átomo único se conserva tal cual. */
export interface ItemAlcance {
  clave: string
  codigo?: string
  descripcion: string
  unidad: string
  cantidad: number
  valor_total: number          // antes de impuestos (Σ por grupo = subtotal)
  grupo: string                // nombre del grupo del resumen `alcance`
}

/** COPIA de lo pactado en la versión aprobada — nunca referencia. */
export interface SnapshotProyecto {
  cliente: string              // nombre del cliente o prospecto
  cliente_nit?: string
  /** dic-2026 — rótulo de la identificación en los PDFs (corte, cronograma).
   *  AUSENTE en proyectos previos ⇒ NIT (migración perezosa del cliente). */
  cliente_tipo_identificacion?: 'nit' | 'cc'
  /** dic-2026 — el cliente tenía la identificación EN TRÁMITE al nacer el
   *  proyecto: los PDFs imprimen «<TIPO>: En trámite» (sin tipo: «IDENTIFICACIÓN»). true o AUSENTE. */
  cliente_identificacion_pendiente?: true
  asunto: string
  contacto?: string
  /** Bloque 1 — identificación del sitio (congelada al nacer, como todo el
   *  snapshot). Alimenta la obra-espejo: nombre_sitio limpio + código del
   *  cliente ('N/A' cuando no asigna). Ausentes en proyectos históricos. */
  nombre_sitio?: string
  codigo_sitio_cliente?: string
  /** Coordenadas GPS del sitio (congeladas al nacer). Alimentan
   *  `obras.coordenadas_sitio` en la obra-espejo (geo-control SST). */
  coordenadas_sitio?: CoordenadasSitio
  valor_venta: number          // total de la versión aprobada (con impuestos)
  /** Venta ANTES de IVA (01-dic-2026) = totales.total − totales.iva de la
   *  versión aprobada — la BASE de utilidad y margen (el IVA es plata de la
   *  DIAN, no utilidad de NEG). CONGELADA al crear el snapshot desde esta
   *  fecha; AUSENTE en snapshots históricos (cero escrituras sobre ellos):
   *  los consumidores la derivan de la versión de cotización (inmutable)
   *  vía ventaAntesIvaDe. En preventivos = valor_venta (la matriz ya es
   *  sin IVA — el IVA se aplica aguas abajo en la facturación). */
  valor_venta_antes_iva?: number
  esquema_tributario: EsquemaTributario
  alcance: AlcanceGrupo[]
  /** Bloque átomo-ítem (29-sep): los ÍTEMS congelados del alcance, con clave
   *  materializada. `alcance` (resumen por grupo) SE CONSERVA — sus lectores
   *  (Lo pactado, LiquidacionModal, actividades_plan, diff PRC) no cambian.
   *  Ausente en snapshots pre-bloque hasta el backfill (que RECONCILIA
   *  contra el resumen, no asume: Σ por grupo == subtotal y conteo == items,
   *  o el proyecto se reporta y no se rellena). Costo medido en prod:
   *  máx ≈ 6 KB con 17 ítems — despreciable frente al límite de 1MB. */
  items_alcance?: ItemAlcance[]
  total_items: number
}

// ── P2-1 — Cambios de alcance del proyecto (03-sep) ──────────────────────────
//
// El alcance congelado se corrige desde una VERSIÓN DE CAMBIO de la cotización
// (aprobada → vN+1 → re-aprobación con evidencia); la CF crearProyectoAlAprobar
// APLICA el cambio al proyecto (snapshot vigente + registro). Tres números
// siempre visibles: aprobado al inicio · aprobado hoy · costo ejecutado — con
// uno solo no se distingue un proyecto que creció por adicionales legítimos de
// uno que se desbordó. Cada entrada de `cambios_alcance` ES el registro del
// PRC-GESTIÓN DEL CAMBIO del SGI (evidencia Trinorma sin formato paralelo).

/** Tipos de componente del cambio, POR GRUPO del alcance.
 *  ETIQUETAS NEUTRAS a propósito (decisión de Giovanny, 03-sep): el diff
 *  compara subtotales por grupo, y un subtotal sube por dos razones
 *  indistinguibles a este nivel — cambió la cantidad o cambió el precio.
 *  'aumento'/'disminucion' no afirman lo que no se puede distinguir (misma
 *  disciplina que la cantidad negociada y "pendientes para el acta").
 *  'cancelacion' y 'adicional' SÍ son distinguibles (grupo removido/nuevo). */
export type TipoComponenteCambio = 'cancelacion' | 'aumento' | 'disminucion' | 'adicional'

export interface ComponenteCambioAlcance {
  grupo: string
  tipo: TipoComponenteCambio
  /** Delta del subtotal del grupo (CD, antes de impuestos) — signo honesto. */
  delta: number
}

/** Registro de UN cambio de alcance aprobado (= un registro PRC del SGI). */
export interface CambioAlcance {
  fecha: Timestamp
  /** Versión de la cotización cuya aprobación produjo el cambio. */
  version: number
  /** Venta nueva − venta anterior (con impuestos) — signo honesto. */
  delta_venta: number
  componentes: ComponenteCambioAlcance[]
  /** Obligatorio — lo escribe quien aprueba la versión de cambio. */
  motivo: string
  aprobado_por: string
}

/** Señal de sincronización (decisión 8 de P2): el alcance cambió DESPUÉS de
 *  definir la preliquidación — hay que revisarla (corregirla o confirmarla
 *  sin cambio, con motivo) antes de confiar en la utilidad. Mientras el flag
 *  viva, las tarjetas de utilidad NO muestran número (ajuste 1 de Giovanny:
 *  no mostrar una cifra creíble sobre datos que sabemos desactualizados). */
export interface AlcanceDesactualizado {
  version: number
  fecha: Timestamp
  grupos_afectados: string[]
}

export const ETIQUETA_COMPONENTE_CAMBIO: Record<TipoComponenteCambio, string> = {
  cancelacion: 'Cancelación',
  aumento: 'Aumento',
  disminucion: 'Disminución',
  adicional: 'Adicional',
}

// ── P2-2 — Resumen de asignaciones denormalizado en el padre ─────────────────
// (vive aquí y no en asignacion.ts para evitar el import circular: es un
// CAMPO del proyecto; asignacion.ts lo importa y lo calcula.)
// Lo mantienen los builders en el mismo writeBatch; la ficha lee la
// subcolección y DETECTA discrepancias (detectarDesincronizacion) — un
// resumen que miente sin avisar es peor que no tenerlo.
export interface ResumenAsignaciones {
  total: number
  por_estado: Partial<Record<string, number>>
  items: { aid: string; contratista_nombre: string; estado: string; valor_contratista: number }[]
  cobertura_completa: boolean
  atomos_sin_asignar: number
  valor_sin_costear: number
  alcance_desactualizado: number
  anticipos_girados: number
  /** Σ vivas: contratista + materiales NEG (solo_mano_obra) — entrada del ind. 3. */
  costo_presupuestado: number
  /** Σ vivas: mano de obra + reembolsos — componente contratistas del ejecutado. */
  costo_contratistas: number
  /** Σ de `costo_ejecutado` MANUAL de las vivas (histórico legacy — era el
   *  costo real TOTAL y GANA íntegro, semántica C3 conservada). 0 = sin manual. */
  costo_ejecutado_manual: number
  /** Señal de IMPLAUSIBILIDAD (03-sep): asignaciones cuyo margen implícito
   *  sobre el CD de sus átomos supera el umbral — el contratista probablemente
   *  NO cubre todo lo que se le atribuyó. NO excluye del indicador (un margen
   *  alto puede ser legítimo — decide un humano); el sistema dice CUÁLES mirar. */
  revisar_cobertura: number
  /** P2-4: administraciones directas vivas SIN estimar (sub-etapa "costo
   *  propio por estimar" — por_estado no distingue tipos). Opcional:
   *  resúmenes anteriores a P2-4 no lo traen. */
  directas_por_estimar?: number
  /** 21-sep (3a): evaluación POR CONTRATISTA — evaluables = vivas de tipo
   *  contratista (directas fuera: NEG no se reevalúa a sí misma); el hito de
   *  cierre exige evaluados == evaluables. Opcionales: resúmenes previos no
   *  los traen (el siguiente write económico los materializa). */
  contratistas_evaluables?: number
  contratistas_evaluados?: number
  /** Parte B del bloque proyección/saldo (28-oct): liquidadas de contratista
   *  con `saldo_final > 0` cuyo saldo AÚN no está pagado (Σ pagos_saldo
   *  vivos < saldo_final). Alimenta la cola "Saldos por pagar" y el gate del
   *  CIERRE (no se cierra con un saldo de contratista sin pagar). Opcional:
   *  resúmenes previos no lo traen — censo 26-oct: CERO liquidaciones en la
   *  historia de prod, así que toda liquidada futura nace con el contador. */
  saldos_pendientes?: number
  /** Parte D (31-oct): solicitudes de anticipo adicional EN EVALUACIÓN de
   *  Gerencia (estado 'solicitada'). Alimenta la cola de la bandeja
   *  administrativa; las devueltas no cuentan (la pelota está en Proyectos).
   *  Opcional: resúmenes previos no lo traen. */
  solicitudes_anticipo_pendientes?: number
}

export interface Proyecto {
  /** = id del doc de origen (cotización o solicitud preventivo) — idempotencia 1:1 */
  id: string
  consecutivo: string          // PRY-YYYY-NNN (server-side, Cloud Function)
  origen: 'cotizacion' | 'preventivo'
  // origen 'cotizacion' (F2.1.a):
  cotizacion_id?: string
  cotizacion_consecutivo?: string
  cotizacion_version?: number  // versión APROBADA de la que se copió el snapshot
  // origen 'preventivo' (F2.2 — IHS):
  solicitud_id?: string
  solicitud_consecutivo?: string
  cliente_id?: string
  prospecto_nombre?: string
  snapshot: SnapshotProyecto
  /** P2-1 — venta aprobada AL INICIO (congelada al crear; jamás se reescribe;
   *  para históricos la siembra la migración). GUARDA DURA en la CF: sin este
   *  campo NO se aplica ningún cambio de alcance — si el cambio corriera
   *  primero, el backfill tomaría la venta ya corregida y el número original
   *  se perdería (los tres números contarían una historia falsa). */
  valor_venta_inicial?: number
  /** P2-1 — registro de cambios de alcance aprobados (PRC del SGI). */
  cambios_alcance?: CambioAlcance[]
  /** P2-1 — el alcance cambió con preliquidación definida: revisar antes de
   *  confiar en la utilidad. Lo pone la CF; lo limpia corregir/confirmar. */
  alcance_desactualizado?: AlcanceDesactualizado
  /** P2-2 — resumen de la subcolección `asignaciones` (bandejas de una sola
   *  query, patrón `activa` de Tareas). Ausente = proyecto pre-migración
   *  (lectura dual vía asignacionesDe). */
  resumen_asignaciones?: ResumenAsignaciones
  estado: EstadoProyecto
  asignacion?: AsignacionProyecto      // F2.1.b — congela la evidencia del proveedor
  permisos?: PermisosProyecto          // F2.1.b — permisos de ingreso
  preliquidacion?: PreliquidacionProyecto  // F2.1.c — definir → aprobar → anticipo
  entregables_ihs?: Partial<Record<EntregableIhsKey, EntregableIhs>>  // F2.3 — solo preventivos
  actividades_plan?: ActividadPlan[]   // Panel ISO ind. 1 — plan con flag ejecutada
  evaluacion_cliente?: EvaluacionCliente  // Panel ISO ind. 4 — encuesta al cierre
  ejecucion?: EjecucionProyecto        // F2.1.d — inicio + ejecutado con evidencia
  entrega?: EntregaProyecto            // F2.1.d — entrega al cliente
  soporte_cliente?: SoporteCliente     // F2.1.d — soporte emitido por el cliente
  /** CORTE DE OBRA (07-nov): avance ACUMULADO por ítem del alcance, con
   *  autor y fecha por registro — se captura cuando ocurre, no al armar el
   *  corte. Lo escriben los GESTORES; el corte lo emite gerencia. */
  avance_items?: import('./corteObra').AvanceItem[]
  /** CORTE v2 (21-nov, DO-FT-MMC-24): interventor/supervisor del cliente —
   *  capturado al emitir el PRIMER corte y recordado para los siguientes
   *  (editable en cada emisión). Es el único dato del encabezado del formato
   *  que no se deriva de ningún documento del sistema. */
  interventor?: string
  /** CRONOGRAMA DE OBRA (08-nov, C2): el BORRADOR del plan mientras se
   *  arma — lo editan los gestores en la ficha. Al emitir (C3) el documento
   *  congelado va a la subcolección cronogramas con consecutivo CRN. */
  cronograma_borrador?: import('./cronograma').BorradorCronograma
  facturacion?: FacturacionProyecto    // LEGACY (pre 07-nov): factura única — leída en dual por facturasDe()
  /** CANÓNICO (07-nov — facturación parcial): la lista de facturas,
   *  append-only, anulación por marcador. Σ vivas = total_facturado. */
  facturas?: FacturaProyecto[]
  /** Denormalizado en cada registro/anulación (las reglas no suman arrays):
   *  Σ de facturas VIVAS. Ausente = proyecto de la era del objeto único. */
  total_facturado?: number
  facturas_anuladas?: FacturaAnulada[] // 08-oct — anular y reemplazar, nunca editar
  pago_cliente?: PagoClienteProyecto   // Administrativa B2 — pago del cliente
  compras_reembolsos?: CompraReembolso[] // Administrativa B3b — línea propia, separada de la mano de obra
  liquidacion?: LiquidacionProyecto    // Administrativa B3b — cierre con el contratista
  cierre?: CierreProyecto              // Administrativa Bfinal — cierre formal del proyecto
  cierre_anticipado?: CierreAnticipado // bloque 28-sep — estado terminal `cancelado`
  // El gate SST (Bloque 3a) NO vive aquí: vive en la proyección
  // `verificaciones_sst/{proyectoId}` (ver types/sigp/verificacionSst.ts) —
  // SST no tiene acceso a `proyectos` (confidencialidad financiera).
  evaluacion_contratista?: EvaluacionContratista  // F2.1.d — evaluación ISO simple
  historial: EntradaHistorialProyecto[]
  creado_por: string
  fecha_creacion: Timestamp
  fecha_actualizacion?: Timestamp
}

/** Venta aprobada al inicio, con fallback pre-migración: un proyecto sin el
 *  campo aún no tuvo cambios (la CF los rehúsa sin él), así que la venta
 *  vigente ES la inicial. */
export const ventaInicialDe = (
  p: Pick<Proyecto, 'valor_venta_inicial' | 'snapshot'>,
): number => p.valor_venta_inicial ?? p.snapshot.valor_venta

// ── Constructor del snapshot (puro — testeable sin Firestore) ──

/** Identificación del cliente que se congela en el snapshot (dic-2026). */
export interface IdentClienteSnapshot {
  tipo?: string | null
  pendiente?: boolean | null
}

/** Campos opcionales del snapshot para el rótulo de identificación: el tipo
 *  si el cliente lo declara (ausente ⇒ nada; los lectores asumen NIT) y la
 *  marca pendiente SOLO en true — jamás `false`. */
export function camposIdentClienteSnapshot(
  i?: IdentClienteSnapshot,
): Pick<SnapshotProyecto, 'cliente_tipo_identificacion' | 'cliente_identificacion_pendiente'> {
  const out: Pick<SnapshotProyecto, 'cliente_tipo_identificacion' | 'cliente_identificacion_pendiente'> = {}
  if (i?.tipo === 'nit' || i?.tipo === 'cc') out.cliente_tipo_identificacion = i.tipo
  if (i?.pendiente === true) out.cliente_identificacion_pendiente = true
  return out
}

/**
 * Construye el snapshot del proyecto a partir de la cotización y su versión
 * APROBADA. El alcance se resume por grupo con la MISMA fuente de agrupación
 * que el constructor y el PDF (`subtotalesPorGrupo`); los ítems huérfanos
 * caen en 'Otros' igual que allá.
 */
export function construirSnapshotProyecto(
  cotizacion: Pick<Cotizacion, 'asunto' | 'contacto' | 'prospecto_nombre' | 'nombre_sitio' | 'codigo_sitio_cliente' | 'coordenadas_sitio'>,
  version: Pick<VersionCotizacion, 'items' | 'totales' | 'esquema' | 'modo_agrupacion' | 'actividades' | 'agrupador'>,
  clienteNombre?: string,
  clienteNit?: string,
  clienteIdent?: IdentClienteSnapshot,
): SnapshotProyecto {
  const modo = modoAgrupacionDe(version)
  const actividades = actividadesDe(version)
  const grupos = subtotalesPorGrupo(version.items, modo, actividades)
  const nombreDeGrupo = new Map(grupos.map(g => [g.grupo_id, g.grupo_nombre]))

  // Conteo de ítems por grupo con el MISMO mapeo de huérfanos que el PDF —
  // y (bloque átomo-ítem) los ÍTEMS congelados con clave materializada:
  // `claveItemAlcance` sobre el orden de la versión aprobada (inmutable), la
  // MISMA función y los MISMOS inputs de las observaciones de preliquidación
  // y del PDF del contratista — coinciden por construcción.
  const porGrupo = new Map<string, number>(grupos.map(g => [g.grupo_id, 0]))
  const itemsAlcance: ItemAlcance[] = []
  version.items.forEach((it, idx) => {
    const id = modo === 'actividad'
      ? (it.actividad_id && porGrupo.has(it.actividad_id) ? it.actividad_id : GRUPO_OTROS_ID)
      : (it.capitulo?.trim() || GRUPO_OTROS_ID)
    porGrupo.set(id, (porGrupo.get(id) ?? 0) + 1)
    itemsAlcance.push({
      clave: claveItemAlcance(it, idx),
      ...(it.codigo?.trim() ? { codigo: it.codigo.trim() } : {}),
      descripcion: it.descripcion,
      unidad: it.unidad,
      cantidad: it.cantidad,
      valor_total: it.valor_total,
      grupo: nombreDeGrupo.get(id) ?? 'Otros',
    })
  })

  return {
    cliente: clienteNombre ?? cotizacion.prospecto_nombre ?? '—',
    ...(clienteNit ? { cliente_nit: clienteNit } : {}),
    ...camposIdentClienteSnapshot(clienteIdent),
    asunto: cotizacion.asunto ?? '',
    ...(cotizacion.contacto ? { contacto: cotizacion.contacto } : {}),
    ...(cotizacion.nombre_sitio?.trim() ? { nombre_sitio: cotizacion.nombre_sitio.trim() } : {}),
    ...(cotizacion.codigo_sitio_cliente?.trim() ? { codigo_sitio_cliente: cotizacion.codigo_sitio_cliente.trim() } : {}),
    ...(esCoordenadaValida(cotizacion.coordenadas_sitio) ? { coordenadas_sitio: cotizacion.coordenadas_sitio } : {}),
    valor_venta: version.totales.total,
    // 01-dic: la base de utilidad/margen se CONGELA junto al total — el IVA
    // no es utilidad. Históricos sin este campo: derivar de la versión.
    valor_venta_antes_iva: version.totales.total - version.totales.iva,
    esquema_tributario: version.esquema,
    alcance: grupos
      .filter(g => (porGrupo.get(g.grupo_id) ?? 0) > 0)
      .map(g => ({ grupo: g.grupo_nombre, items: porGrupo.get(g.grupo_id) ?? 0, subtotal: g.subtotal })),
    items_alcance: itemsAlcance,
    total_items: version.items.length,
  }
}
