// P2-2 · SB1 — motor de asignaciones múltiples.
//
// PESO ESPECIAL en liquidación (señalado por Giovanny): en 44 proyectos de
// prod hay CERO liquidaciones — el camino nunca corrió; estos tests + el E2E
// son la única validación que tendrá antes de mover dinero real.
import { describe, it, expect } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import {
  construirAsignacionMulti, construirAsignacionHistorica,
  patchDefinirPreliquidacion, patchAprobarPreliquidacion,
  patchGirarAnticipo, patchCorregirPreliquidacion, patchLiquidarAsignacion,
  patchCancelarAsignacion, patchAjustarAtomos, patchResolverSenal,
  valorAlcanceDe, coberturaDe, baseMargenDe, ETIQUETA_BASE_MARGEN,
  sintetizarAsignacionLegacy, estadoAsignacionLegacyDe, asignacionesDe,
  resumenAsignacionesDe, detectarDesincronizacion, subEtapaDe, SUB_ETAPAS_PREPARACION,
  mapearEstadoV2, asignacionesLiquidadas, costoPresupuestadoAsignaciones, costoContratistasDe,
  atomosTomados, TRANSICIONES_ASIGNACION, ESTADOS_ASIGNACION,
  separarSenales, diasSenal, UMBRAL_SENAL_ALCANCE_DIAS,
} from '../asignacion'
import { subEtapaProyectoDe, ESTADOS_PREPARACION_PROYECTO } from '../asignacion'
import {
  tipoDe, patchMarcarAdministracionDirecta, patchEstimarDirecta, patchCerrarDirecta,
  habilitaEjecucionDe,
} from '../asignacion'
import { asignacionesPorAprobar, asignacionesPorGirar, pendientesVerificacionDe } from '../proyecto'
import { puenteLiquidadoContratista } from '../asignacion'
import type { AsignacionContratista, ResumenAsignaciones } from '../asignacion'
import type { AlcanceGrupo, Proyecto } from '../proyecto'

const ts = Timestamp.fromDate(new Date('2026-09-03T12:00:00Z'))

// El alcance VIGENTE de Megacenter tras el cambio de P2-1 (sin la Fibra):
const ALCANCE_MEGACENTER: AlcanceGrupo[] = [
  { grupo: 'Protección de equipos y limpieza', items: 2, subtotal: 1_965_120 },
  { grupo: 'Apertura de grietas o fisuras', items: 3, subtotal: 13_132_251 },
  { grupo: 'Reparación de grietas o fisuras', items: 4, subtotal: 30_330_605 },
  { grupo: 'Ensayos y diagnóstico estructural', items: 2, subtotal: 6_463_735 },
]
const CD_VIGENTE = 51_891_711

const hector = { id: 'c7DH', nombre: 'HECTOR YESID BUITRAGO', cedula: '10002721856', estado: 'activo' }

const base = (over: Partial<AsignacionContratista> = {}): AsignacionContratista => ({
  id: 'a1', contratista_id: 'c7DH', contratista_nombre: 'HECTOR',
  habilitacion_snapshot: { estado: 'activo', fuente: 'x', fecha_consulta: ts },
  atomos: ['Ensayos y diagnóstico estructural'], modalidad: 'todo_costo',
  estado: 'asignada', compras_reembolsos: [], asignado_por: 'u', fecha: ts,
  historial: [], fecha_creacion: ts, ...over,
})

describe('construirAsignacionMulti — invariante duro de átomos', () => {
  it('feliz: Héctor con SOLO Ensayos (átomo confirmado por Giovanny)', () => {
    const a = construirAsignacionMulti(hector, ['Ensayos y diagnóstico estructural'], 'todo_costo', undefined, ALCANCE_MEGACENTER, [], 'u', ts)
    expect(a.estado).toBe('asignada')
    expect(a.atomos).toEqual(['Ensayos y diagnóstico estructural'])
    expect(a.contratista_documento).toBe('10002721856')
  })
  it('átomo YA TOMADO por una asignación viva → LANZA, no advierte', () => {
    const existente = base({ atomos: ['Ensayos y diagnóstico estructural'] })
    expect(() => construirAsignacionMulti(hector, ['Ensayos y diagnóstico estructural'], 'todo_costo', undefined, ALCANCE_MEGACENTER, [existente], 'u', ts))
      .toThrow(/ya está asignada/)
  })
  it('átomo de una asignación CANCELADA queda libre (la cancelación libera)', () => {
    const cancelada = base({ estado: 'cancelada' })
    expect(() => construirAsignacionMulti(hector, ['Ensayos y diagnóstico estructural'], 'todo_costo', undefined, ALCANCE_MEGACENTER, [cancelada], 'u', ts))
      .not.toThrow()
  })
  it('contratista no habilitado / átomo inexistente / vacíos / solo_mano_obra sin materiales → lanzan', () => {
    expect(() => construirAsignacionMulti({ ...hector, estado: 'inactivo' }, ['Ensayos y diagnóstico estructural'], 'todo_costo', undefined, ALCANCE_MEGACENTER, [], 'u', ts)).toThrow(/habilitados/)
    expect(() => construirAsignacionMulti(hector, ['No existe'], 'todo_costo', undefined, ALCANCE_MEGACENTER, [], 'u', ts)).toThrow(/ya no existe\(n\) en el alcance vigente/)
    expect(() => construirAsignacionMulti(hector, [], 'todo_costo', undefined, ALCANCE_MEGACENTER, [], 'u', ts)).toThrow(/al menos una/)
    expect(() => construirAsignacionMulti(hector, ['Ensayos y diagnóstico estructural'], 'solo_mano_obra', undefined, ALCANCE_MEGACENTER, [], 'u', ts)).toThrow(/materiales/)
  })
})

describe('construirAsignacionHistorica — registro retroactivo SIN simular el flujo (caso PRY-2026-024)', () => {
  const otroContratista = { id: 'cX', nombre: 'CONTRATISTA PAGADO AFUERA', estado: 'inactivo' }
  const atomosH = ['Apertura de grietas o fisuras', 'Reparación de grietas o fisuras']

  it('nace liquidada, marcada retroactiva, SIN aprobación / SIN anticipo / SIN objeto liquidacion', () => {
    const a = construirAsignacionHistorica(otroContratista, atomosH, 'solo_mano_obra', undefined,
      12_000_000, 'Pago de 2026-07 por fuera del panel — la contabilidad lo tiene', ALCANCE_MEGACENTER, [], 'u', ts)
    expect(a.estado).toBe('liquidada')
    expect(a.registro_historico).toEqual({ motivo: 'Pago de 2026-07 por fuera del panel — la contabilidad lo tiene', registrado_por: 'u', fecha: ts })
    expect(a.preliquidacion!.valor_contratista).toBe(12_000_000)
    expect(a.preliquidacion!.base_margen).toBe('cd_atomos')
    expect(a.preliquidacion!.valor_alcance).toBe(13_132_251 + 30_330_605)
    // los controles que NO ocurrieron no se fabrican:
    expect(a.preliquidacion!.aprobada_por).toBeUndefined()
    expect(a.preliquidacion!.anticipo).toBeUndefined()
    expect(a.liquidacion).toBeUndefined()
    // solo_mano_obra sin materiales conocidos → 0 honesto, no un número inventado
    expect(a.valor_materiales).toBe(0)
    // el historial dice cómo llegó el dato:
    expect(a.historial[0].motivo).toMatch(/REGISTRO HISTÓRICO retroactivo/)
    expect(a.historial[0].motivo).toMatch(/No siguió el flujo/)
  })
  it('NO exige contratista habilitado (hechos pasados) pero el snapshot registra el estado ACTUAL', () => {
    const a = construirAsignacionHistorica(otroContratista, atomosH, 'todo_costo', undefined,
      1_000_000, 'motivo', ALCANCE_MEGACENTER, [], 'u', ts)
    expect(a.habilitacion_snapshot.estado).toBe('inactivo')
    expect(a.habilitacion_snapshot.fuente).toMatch(/histórico: no aplica gate/)
  })
  it('motivo vacío / valor 0 / átomo tomado o inexistente → LANZAN (invariantes intactos)', () => {
    expect(() => construirAsignacionHistorica(otroContratista, atomosH, 'todo_costo', undefined, 1, '  ', ALCANCE_MEGACENTER, [], 'u', ts)).toThrow(/motivo/)
    expect(() => construirAsignacionHistorica(otroContratista, atomosH, 'todo_costo', undefined, 0, 'm', ALCANCE_MEGACENTER, [], 'u', ts)).toThrow(/valor realmente pagado/)
    const viva = base({ atomos: ['Apertura de grietas o fisuras'] })
    expect(() => construirAsignacionHistorica(otroContratista, atomosH, 'todo_costo', undefined, 1, 'm', ALCANCE_MEGACENTER, [viva], 'u', ts)).toThrow(/ya está asignada/)
    expect(() => construirAsignacionHistorica(otroContratista, ['No existe'], 'todo_costo', undefined, 1, 'm', ALCANCE_MEGACENTER, [], 'u', ts)).toThrow(/ya no existe\(n\) en el alcance vigente/)
  })
  it('el costo ENTRA al indicador y al presupuesto (el objetivo) y cubre sus átomos', () => {
    const a = { ...construirAsignacionHistorica(otroContratista, atomosH, 'solo_mano_obra', 3_000_000,
      12_000_000, 'm', ALCANCE_MEGACENTER, [], 'u', ts), id: 'h1' } as AsignacionContratista
    expect(costoPresupuestadoAsignaciones([a])).toBe(15_000_000)   // pagado + materiales NEG
    expect(costoContratistasDe([a])).toBe(12_000_000)
    const r = resumenAsignacionesDe([a], ALCANCE_MEGACENTER)
    expect(r.costo_presupuestado).toBe(15_000_000)
    expect(r.costo_contratistas).toBe(12_000_000)
    expect(atomosTomados([a]).has('Apertura de grietas o fisuras')).toBe(true)
    // liquidada = terminal: cero pendientes en bandeja por esta asignación
    expect(TRANSICIONES_ASIGNACION.liquidada).toEqual([])
  })
})

describe('P2-4 — ADMINISTRACIÓN DIRECTA: sin ciclo de pago, identidad del contratista real (caso Microlink)', () => {
  const directaBase = (over: Partial<AsignacionContratista> = {}): AsignacionContratista => base({
    id: 'd1', tipo: 'administracion_directa',
    contratista_id: 'contratista_neg_001', contratista_nombre: 'NEG INGENIERÍA S.A.S. BIC',
    atomos: ['Ensayos y diagnóstico estructural'], ...over,
  })

  it('marcar una existente (Microlink): solo sin tipo fijado, SIN economía y en asignada — el historial de la migración se conserva', () => {
    const microlink = base({ id: 'ml', legacy: true })   // migrada, contratista correcto, sin economía
    const r = patchMarcarAdministracionDirecta(microlink, 'u', ts)!
    expect(r.sub.tipo).toBe('administracion_directa')
    expect(r.entradaHistorial.motivo).toMatch(/sin ciclo de pago/)
    // guardas: tipo ya fijado / con economía / fuera de asignada → null
    expect(patchMarcarAdministracionDirecta(directaBase(), 'u', ts)).toBeNull()
    expect(patchMarcarAdministracionDirecta(base({ preliquidacion: { valor_alcance: 1, valor_contratista: 1, anticipo_pct: 50, definida_por: 'g', fecha_definicion: ts } }), 'u', ts)).toBeNull()
    expect(patchMarcarAdministracionDirecta(base({ estado: 'cancelada' }), 'u', ts)).toBeNull()
  })

  it('estimar: siembra preliquidación con base cd_atomos y anticipo 0 — SIN aprobación por diseño (control = implausibilidad + traza)', () => {
    const r = patchEstimarDirecta(directaBase(), 4_500_000, 12, ALCANCE_MEGACENTER, 'u', ts)!
    expect(r.sub.estado).toBe('estimada')
    expect(r.sub.preliquidacion!.valor_contratista).toBe(4_500_000)
    expect(r.sub.preliquidacion!.valor_alcance).toBe(6_463_735)
    expect(r.sub.preliquidacion!.base_margen).toBe('cd_atomos')
    expect(r.sub.preliquidacion!.anticipo_pct).toBe(0)
    expect(r.sub.preliquidacion!.aprobada_por).toBeUndefined()
    expect(r.sub.preliquidacion!.anticipo).toBeUndefined()
    expect(r.sub.dias_equipo).toBe(12)
    expect(r.entradaHistorial.motivo).toMatch(/sin aprobación por diseño/)
    // re-estimar exige motivo; con motivo pasa y resuelve la señal
    const estimada = { ...directaBase(), ...r.sub } as AsignacionContratista
    expect(patchEstimarDirecta(estimada, 5_000_000, undefined, ALCANCE_MEGACENTER, 'u', ts)).toBeNull()
    const conSenal = { ...estimada, alcance_desactualizado: { version: 2, fecha: ts, atomos_afectados: [] } } as AsignacionContratista
    const r2 = patchEstimarDirecta(conSenal, 5_000_000, undefined, ALCANCE_MEGACENTER, 'u', ts, 'subió el alcance')!
    expect(r2.resuelveSenal).toBe(true)
    // los builders no se cruzan: estimar un CONTRATISTA → null; definir una DIRECTA → null
    expect(patchEstimarDirecta(base(), 1, undefined, ALCANCE_MEGACENTER, 'u', ts)).toBeNull()
    expect(patchDefinirPreliquidacion(directaBase(), { modalidad_factura: 'sin_iva', componentes: { valor_base: 1 }, anticipo_pct: 50 }, ALCANCE_MEGACENTER, 'u', ts)).toBeNull()
  })

  it('cerrar: estimado INTACTO + costo real al ejecutado (pactado vs. liquidado del personal propio)', () => {
    const est = { ...directaBase(), ...patchEstimarDirecta(directaBase(), 4_500_000, 12, ALCANCE_MEGACENTER, 'u', ts)!.sub } as AsignacionContratista
    const r = patchCerrarDirecta(est, 5_100_000, 14, 'se ocuparon 2 días más', 'u', ts)!
    expect(r.sub.estado).toBe('liquidada')
    expect(r.sub.cierre_directa!.costo_real).toBe(5_100_000)
    expect(r.sub.cierre_directa!.dias_reales).toBe(14)
    expect(r.entradaHistorial.motivo).toMatch(/estimado 4500000 · real 5100000/)
    const cerrada = { ...est, ...r.sub } as AsignacionContratista
    // presupuestado = estimado (línea base no se mueve); ejecutado = REAL
    expect(costoPresupuestadoAsignaciones([cerrada])).toBe(4_500_000)
    expect(costoContratistasDe([cerrada])).toBe(5_100_000)
    expect(costoContratistasDe([est])).toBe(4_500_000)   // mientras corre, el estimado
    // cerrar solo desde estimada
    expect(patchCerrarDirecta(directaBase(), 1, undefined, undefined, 'u', ts)).toBeNull()
    expect(patchCerrarDirecta(base({ estado: 'anticipo_girado' }), 1, undefined, undefined, 'u', ts)).toBeNull()
  })

  it('gate a ejecución (Microlink): ≥1 estimada habilita sin anticipos; sub-etapa y resumen dicen la verdad', () => {
    const sinEstimar = directaBase()
    const est = { ...directaBase(), ...patchEstimarDirecta(directaBase(), 4_500_000, undefined, ALCANCE_MEGACENTER, 'u', ts)!.sub } as AsignacionContratista
    const rSin = resumenAsignacionesDe([sinEstimar], ALCANCE_MEGACENTER)
    const rEst = resumenAsignacionesDe([est], ALCANCE_MEGACENTER)
    expect(habilitaEjecucionDe(rSin)).toBe(false)
    expect(habilitaEjecucionDe(rEst)).toBe(true)
    expect(habilitaEjecucionDe(undefined)).toBe(false)
    expect(rSin.directas_por_estimar).toBe(1)
    expect(rEst.directas_por_estimar).toBe(0)
    // sub-etapa: SOLO directas sin estimar → chip propio; mixta → manda el contratista
    expect(subEtapaDe({ resumen_asignaciones: rSin } as never)).toBe('costo_propio_por_estimar')
    const mixta = resumenAsignacionesDe([sinEstimar, base({ id: 'c2', atomos: ['Protección de equipos y limpieza'] })], ALCANCE_MEGACENTER)
    expect(subEtapaDe({ resumen_asignaciones: mixta } as never)).toBe('preliquidacion_pendiente')
    expect(tipoDe(base())).toBe('contratista')
    expect(tipoDe(directaBase())).toBe('administracion_directa')
  })
})

describe('07-sep — puente materializado a liquidado_contratista (hallazgo Tesoro III)', () => {
  const liq = (over: Partial<AsignacionContratista> = {}) => base({ estado: 'liquidada', ...over })
  it('última liquidada + proyecto en pagado_cliente → puente; con una viva → no', () => {
    expect(puenteLiquidadoContratista([liq()], 'pagado_cliente')).toBe(true)
    expect(puenteLiquidadoContratista([liq(), base({ id: 'a2', estado: 'anticipo_girado' })], 'pagado_cliente')).toBe(false)
  })
  it('canceladas SIN incurrido no bloquean; CON incurrido sí (queda pendiente de liquidar)', () => {
    const cancelSin = base({ id: 'c1', estado: 'cancelada', cancelacion: { fecha: ts, por: 'u', motivo: 'x', incurrido: { anticipo: 0, reembolsos: 0, total: 0 } } })
    const cancelCon = base({ id: 'c2', estado: 'cancelada', cancelacion: { fecha: ts, por: 'u', motivo: 'x', incurrido: { anticipo: 100, reembolsos: 0, total: 100 } } })
    expect(puenteLiquidadoContratista([liq(), cancelSin], 'pagado_cliente')).toBe(true)
    expect(puenteLiquidadoContratista([liq(), cancelCon], 'pagado_cliente')).toBe(false)
  })
  it('directa cerrada como última → puente; fuera del ciclo administrativo → NO transiciona', () => {
    const directaCerrada = liq({ id: 'd1', tipo: 'administracion_directa', cierre_directa: { costo_real: 1, cerrada_por: 'u', fecha: ts } })
    expect(puenteLiquidadoContratista([directaCerrada], 'pagado_cliente')).toBe(true)
    expect(puenteLiquidadoContratista([directaCerrada], 'facturado')).toBe(true)   // anticipada
    expect(puenteLiquidadoContratista([directaCerrada], 'en_ejecucion')).toBe(false)
    expect(puenteLiquidadoContratista([directaCerrada], 'ejecutado')).toBe(false)
    expect(puenteLiquidadoContratista([], 'pagado_cliente')).toBe(false)   // sin asignaciones no hay evidencia
  })
})

describe('07-sep — pendientesVerificacionDe (el predicado del badge de la cola)', () => {
  it('pendiente = en cola (facturado|pagado) y SIN aval al día', () => {
    const vs = [
      { estado: 'facturado' },                                                    // sin gate → pendiente
      { estado: 'pagado_cliente', sst_gate: { estado: 'con_novedad', verificado_por: 'x', fecha: ts } },  // novedad → pendiente
      { estado: 'pagado_cliente', sst_gate: { estado: 'al_dia', verificado_por: 'x', fecha: ts } },       // avalado → fuera
      { estado: 'liquidado_contratista' },                                        // fuera de cola
      { estado: 'cerrado' },
    ] as never[]
    expect(pendientesVerificacionDe(vs)).toBe(2)
    expect(pendientesVerificacionDe([])).toBe(0)
  })
})

describe('cobertura — los números exactos de Megacenter (la verdad del proyecto)', () => {
  it('Héctor solo con Ensayos → $45.427.976 sin costear (87,5% del CD)', () => {
    const asigs = [base()]
    const cob = coberturaDe(ALCANCE_MEGACENTER, asigs)
    expect(cob.completa).toBe(false)
    expect(cob.sin_asignar.length).toBe(3)
    expect(cob.valor_sin_costear).toBe(45_427_976)
    expect(valorAlcanceDe(['Ensayos y diagnóstico estructural'], ALCANCE_MEGACENTER)).toBe(6_463_735)
    expect(6_463_735 + 45_427_976).toBe(CD_VIGENTE)
  })
  it('cobertura completa cuando todos los átomos están en asignaciones vivas', () => {
    const a1 = base()
    const a2 = base({ id: 'a2', atomos: ['Protección de equipos y limpieza', 'Apertura de grietas o fisuras', 'Reparación de grietas o fisuras'] })
    expect(coberturaDe(ALCANCE_MEGACENTER, [a1, a2]).completa).toBe(true)
  })
})

describe('condición A — la base del margen se ROTULA y las legacy no se disfrazan', () => {
  it('nueva → cd_atomos · legacy → venta_total_legacy, con etiquetas distintas', () => {
    expect(baseMargenDe({ legacy: undefined })).toBe('cd_atomos')
    expect(baseMargenDe({ legacy: true })).toBe('venta_total_legacy')
    expect(ETIQUETA_BASE_MARGEN.cd_atomos).not.toBe(ETIQUETA_BASE_MARGEN.venta_total_legacy)
    expect(ETIQUETA_BASE_MARGEN.venta_total_legacy).toMatch(/anterior/)
  })
})

describe('ciclo económico: definir → aprobar → girar', () => {
  it('definir congela valor_alcance = CD de SUS átomos', () => {
    const r = patchDefinirPreliquidacion(base(), { modalidad_factura: 'sin_iva', componentes: { valor_base: 4_000_000 }, anticipo_pct: 50 }, ALCANCE_MEGACENTER, 'u', ts)!
    expect(r.sub.estado).toBe('preliquidacion_definida')
    expect(r.sub.preliquidacion!.valor_alcance).toBe(6_463_735)
    expect(r.sub.preliquidacion!.valor_contratista).toBe(4_000_000)
  })
  it('aprobar con salvedad (respaldo) y sin ella (titular); girar exige aprobada', () => {
    const definida = base({ estado: 'preliquidacion_definida', preliquidacion: { valor_alcance: 6_463_735, valor_contratista: 4_000_000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts } })
    const ap = patchAprobarPreliquidacion(definida, 'marcela', ts)!
    expect(ap.sub.estado).toBe('preliquidacion_aprobada')
    expect(ap.sub.preliquidacion!.salvedad).toBeUndefined()
    const resp = patchAprobarPreliquidacion(definida, 'gg', ts, 'titular de viaje')!
    expect(resp.sub.preliquidacion!.salvedad).toBe('titular de viaje')
    expect(patchGirarAnticipo(definida, { fecha: ts, valor: 1, registrado_por: 'm' }, 'm', ts)).toBeNull()
    const aprobada = { ...definida, estado: 'preliquidacion_aprobada' as const, preliquidacion: ap.sub.preliquidacion! }
    const giro = patchGirarAnticipo(aprobada, { fecha: ts, valor: 2_000_000, registrado_por: 'm' }, 'm', ts)!
    expect(giro.sub.estado).toBe('anticipo_girado')
    // 28-oct: el giro vive en la lista canónica giros[] (anticipos múltiples)
    expect(giro.sub.preliquidacion!.giros).toHaveLength(1)
    expect(giro.sub.preliquidacion!.giros![0].valor).toBe(2_000_000)
    expect(giro.sobreAcordado).toBe(false)
  })
})

describe('corrección — revierte vs ajuste, y resuelve la señal', () => {
  const girada = base({
    estado: 'anticipo_girado',
    preliquidacion: { valor_alcance: 6_463_735, valor_contratista: 4_000_000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts, aprobada_por: 'm', fecha_aprobacion: ts, anticipo: { fecha: ts, valor: 2_000_000, registrado_por: 'm' } },
    alcance_desactualizado: { version: 5, fecha: ts, atomos_afectados: ['X'] },
  })
  it('proyecto pre-ejecución → REVIERTE (retira aprobación) + resuelveSenal', () => {
    const r = patchCorregirPreliquidacion(girada, false, { valor_contratista: 3_500_000, anticipo_pct: 50 }, 'error de digitación', 'u', ts)!
    expect(r.revierte).toBe(true)
    expect(r.sub.estado).toBe('preliquidacion_definida')
    expect(r.sub.preliquidacion!.aprobada_por).toBeUndefined()
    expect(r.sub.preliquidacion!.anticipo!.valor).toBe(2_000_000)   // el giro es hecho consumado
    expect(r.resuelveSenal).toBe(true)
  })
  it('proyecto en ejecución → AJUSTE trazable sin re-aprobación', () => {
    const r = patchCorregirPreliquidacion(girada, true, { valor_contratista: 4_200_000, anticipo_pct: 50 }, 'compra olvidada', 'u', ts)!
    expect(r.ajuste).toBe(true)
    expect(r.sub.estado).toBe('anticipo_girado')
    expect(r.sub.preliquidacion!.aprobada_por).toBe('m')
    expect(r.sub.preliquidacion!.ajuste_pendiente_liquidacion).toBe(true)
  })
  it('sin cambio de valores / liquidada / sin motivo → null', () => {
    expect(patchCorregirPreliquidacion(girada, false, { valor_contratista: 4_000_000, anticipo_pct: 50 }, 'x', 'u', ts)).toBeNull()
    expect(patchCorregirPreliquidacion({ ...girada, estado: 'liquidada' }, false, { valor_contratista: 1, anticipo_pct: 50 }, 'x', 'u', ts)).toBeNull()
    expect(patchCorregirPreliquidacion(girada, false, { valor_contratista: 1, anticipo_pct: 50 }, '  ', 'u', ts)).toBeNull()
  })
})

describe('LIQUIDACIÓN — el camino que nunca corrió en prod (peso máximo)', () => {
  const girada = base({
    estado: 'anticipo_girado',
    preliquidacion: {
      valor_alcance: 6_463_735, valor_contratista: 4_000_000, anticipo_pct: 50,
      definida_por: 'u', fecha_definicion: ts, aprobada_por: 'm', fecha_aprobacion: ts,
      anticipo: { fecha: ts, valor: 2_000_000, registrado_por: 'm' },
    },
    compras_reembolsos: [
      { concepto: 'Epóxico', valor: 350_000, registrado_por: 'u', fecha: ts },
      { concepto: 'Transporte', valor: 150_000, registrado_por: 'u', fecha: ts },
    ],
  })

  it('CASO COMPLETO: anticipo + reembolsos + retenciones — cada peso en su lugar', () => {
    const r = patchLiquidarAsignacion(girada, 'pagado_cliente',
      { retenciones: [{ concepto: 'Garantía 5%', valor: 200_000 }, { concepto: 'ReteICA', valor: 50_000 }] },
      true, 'marcela', ts)!
    const l = r.liquidacion
    expect(l.mano_obra).toBe(4_000_000)
    expect(l.diferencia).toBe(500_000)                 // Σ reembolsos
    expect(l.total_final).toBe(4_500_000)              // mano de obra + reembolsos
    expect(l.anticipo_girado).toBe(2_000_000)          // el giro REAL
    expect(l.saldo_final).toBe(4_500_000 - 2_000_000 - 250_000)   // = 2.250.000
    expect(l.es_igual).toBe(false)
    expect(l.retenciones.length).toBe(2)
    expect(r.sub.estado).toBe('liquidada')
    expect(r.sub.preliquidacion!.ajuste_pendiente_liquidacion).toBeUndefined()
  })

  it('SOBRE-GIRO: el saldo negativo se muestra, jamás se recorta', () => {
    const sobre = { ...girada, preliquidacion: { ...girada.preliquidacion!, anticipo: { fecha: ts, valor: 5_000_000, registrado_por: 'm' } } }
    const r = patchLiquidarAsignacion(sobre, 'pagado_cliente', { retenciones: [] }, true, 'm', ts)!
    expect(r.liquidacion.saldo_final).toBe(4_500_000 - 5_000_000)   // −500.000 honesto
  })

  it('es_igual SOLO sin reembolsos y sin ajustes pendientes', () => {
    const limpia = { ...girada, compras_reembolsos: [] }
    expect(patchLiquidarAsignacion(limpia, 'pagado_cliente', { retenciones: [] }, true, 'm', ts)!.liquidacion.es_igual).toBe(true)
    const conAjuste = { ...limpia, preliquidacion: { ...limpia.preliquidacion!, ajuste_pendiente_liquidacion: true } }
    expect(patchLiquidarAsignacion(conAjuste, 'pagado_cliente', { retenciones: [] }, true, 'm', ts)!.liquidacion.es_igual).toBe(false)
  })

  it('GATE SST caído → null (innegociable, además de la regla)', () => {
    expect(patchLiquidarAsignacion(girada, 'pagado_cliente', { retenciones: [] }, false, 'm', ts)).toBeNull()
  })

  it('ORIGEN: pagado_cliente normal · facturado SOLO anticipada completa · otro → null', () => {
    expect(patchLiquidarAsignacion(girada, 'facturado', { retenciones: [] }, true, 'm', ts)).toBeNull()   // sin justificación
    const ant = patchLiquidarAsignacion(girada, 'facturado',
      { retenciones: [], justificacion_anticipada: 'acuerdo de gerencias', acuerdo_con: 'Giovanny', acuerdo_fecha: ts }, true, 'm', ts)!
    expect(ant.liquidacion.liquidacion_anticipada).toBe(true)
    expect(patchLiquidarAsignacion(girada, 'en_ejecucion', { retenciones: [] }, true, 'm', ts)).toBeNull()
  })

  it('estado inválido de la asignación → null (definida/aprobada no se liquidan)', () => {
    expect(patchLiquidarAsignacion({ ...girada, estado: 'preliquidacion_aprobada' }, 'pagado_cliente', { retenciones: [] }, true, 'm', ts)).toBeNull()
  })

  it('CANCELADA con incurrido: liquida LO INCURRIDO (cierre anticipado), no el pactado', () => {
    const cancelada = {
      ...girada, estado: 'cancelada' as const,
      cancelacion: { fecha: ts, por: 'u', motivo: 'obra suspendida', incurrido: { anticipo: 2_000_000, reembolsos: 500_000, total: 2_500_000 } },
    }
    const r = patchLiquidarAsignacion(cancelada, 'pagado_cliente', { retenciones: [] }, true, 'm', ts)!
    expect(r.liquidacion.es_cancelacion).toBe(true)
    expect(r.liquidacion.mano_obra).toBe(2_000_000)     // lo incurrido, no 4.000.000
    expect(r.liquidacion.total_final).toBe(2_500_000)
    expect(r.liquidacion.saldo_final).toBe(2_500_000 - 2_000_000)   // reembolsos por pagar
  })

  it('CANCELADA sin incurrido → null (terminal, no hay nada que liquidar)', () => {
    const limpia = base({ estado: 'cancelada', cancelacion: { fecha: ts, por: 'u', motivo: 'x', incurrido: { anticipo: 0, reembolsos: 0, total: 0 } } })
    expect(patchLiquidarAsignacion(limpia, 'pagado_cliente', { retenciones: [] }, true, 'm', ts)).toBeNull()
  })
})

describe('cancelación — el caso general con valores en cero', () => {
  it('sin plata afuera → incurrido 0 (terminal); con anticipo+reembolsos → registrado y pendiente', () => {
    const r0 = patchCancelarAsignacion(base(), 'ya no se necesita', 'u', ts)!
    expect(r0.incurrido).toEqual({ anticipo: 0, reembolsos: 0, total: 0 })
    const con = base({
      estado: 'anticipo_girado',
      preliquidacion: { valor_alcance: 1, valor_contratista: 4_000_000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts, anticipo: { fecha: ts, valor: 2_000_000, registrado_por: 'm' } },
      compras_reembolsos: [{ concepto: 'x', valor: 300_000, registrado_por: 'u', fecha: ts }],
    })
    const r = patchCancelarAsignacion(con, 'cliente suspendió la obra', 'u', ts)!
    expect(r.incurrido).toEqual({ anticipo: 2_000_000, reembolsos: 300_000, total: 2_300_000 })
    expect(r.entradaHistorial.motivo).toMatch(/PENDIENTE DE LIQUIDAR/)
  })
  it('liquidada/cancelada no se cancelan; sin motivo → null', () => {
    expect(patchCancelarAsignacion(base({ estado: 'liquidada' }), 'x', 'u', ts)).toBeNull()
    expect(patchCancelarAsignacion(base(), '  ', 'u', ts)).toBeNull()
  })
})

describe('ajustar átomos — el caso Megacenter tras la migración', () => {
  const legacy = base({
    id: 'legacy', legacy: true,
    atomos: ALCANCE_MEGACENTER.map(g => g.grupo),   // la migración le da TODOS
    estado: 'anticipo_girado',
    preliquidacion: { valor_alcance: 105_622_769, valor_contratista: 5_200_000, anticipo_pct: 60, definida_por: 'g', fecha_definicion: ts, aprobada_por: 'm', fecha_aprobacion: ts, anticipo: { fecha: ts, valor: 3_120_000, registrado_por: 'm' } },
  })
  it('recortar a Ensayos: recalcula valor_alcance, libera 3 átomos — el valor se CONFIRMA en el acto (29-sep)', () => {
    // proyecto en ejecución (caso real): conserva la aprobación y marca AJUSTE
    const r = patchAjustarAtomos(legacy, ['Ensayos y diagnóstico estructural'], ALCANCE_MEGACENTER, [legacy], 'átomo confirmado por Giovanny', 'u', ts, 5_200_000, true)!
    expect(r.sub.atomos).toEqual(['Ensayos y diagnóstico estructural'])
    expect(r.sub.preliquidacion!.valor_alcance).toBe(6_463_735)
    // el valor fue REVISADO en el mismo acto → SIN señal nueva; queda el flag
    // de ajuste para reconciliar en la liquidación (Hotfix B)
    expect(r.sub.alcance_desactualizado).toBeUndefined()
    expect(r.sub.preliquidacion!.ajuste_pendiente_liquidacion).toBe(true)
    expect(r.sub.preliquidacion!.aprobada_por).toBe('m')           // conservada (en ejecución)
    expect(r.revierte).toBe(false)
    expect(r.entradaHistorial.motivo).toContain('CONFIRMADO igual')
    // y la cobertura del proyecto pasa a mostrar la verdad:
    const despues = { ...legacy, ...r.sub } as AsignacionContratista
    expect(coberturaDe(ALCANCE_MEGACENTER, [despues]).valor_sin_costear).toBe(45_427_976)
    // CONDICIÓN A tras el ajuste: la base cambió a CD de átomos y el rótulo
    // viaja con ella — `legacy` queda solo como procedencia (badge migrada).
    expect(r.sub.preliquidacion!.base_margen).toBe('cd_atomos')
    expect(baseMargenDe(despues)).toBe('cd_atomos')
    expect(despues.legacy).toBe(true)
    // sin ajuste, la migrada sigue rotulada con la base anterior:
    expect(baseMargenDe(legacy)).toBe('venta_total_legacy')
  })
  it('con preliquidación y SIN valor confirmado → null (la pantalla no deja reducir sin revisar el precio)', () => {
    expect(patchAjustarAtomos(legacy, ['Ensayos y diagnóstico estructural'], ALCANCE_MEGACENTER, [legacy], 'x', 'u', ts)).toBeNull()
  })
  it('PRE-ejecución sobre aprobada: REVIERTE a definida (re-aprobación) y el valor nuevo queda', () => {
    const r = patchAjustarAtomos(legacy, ['Ensayos y diagnóstico estructural'], ALCANCE_MEGACENTER, [legacy], 'recorte', 'u', ts, 3_000_000, false)!
    expect(r.revierte).toBe(true)
    expect(r.sub.estado).toBe('preliquidacion_definida')
    expect(r.sub.preliquidacion!.aprobada_por).toBeUndefined()
    expect(r.sub.preliquidacion!.valor_contratista).toBe(3_000_000)
    expect(r.sub.preliquidacion!.anticipo?.valor).toBe(3_120_000)  // el giro es un hecho, se conserva
    expect(r.entradaHistorial.motivo).toContain('5200000 → 3000000')
  })
  it('guarda de SOBRE-GIRO: valor confirmado bajo el anticipo girado ADVIERTE (historial), no bloquea', () => {
    // anticipo girado 3.120.000; confirmar 2.000.000 → sobrepago de 1.120.000
    const r = patchAjustarAtomos(legacy, ['Ensayos y diagnóstico estructural'], ALCANCE_MEGACENTER, [legacy], 'recorte fuerte', 'u', ts, 2_000_000, true)!
    expect(r.sobreGiro).toBe(true)
    expect(r.entradaHistorial.motivo).toContain('SOBRE-GIRO')
    expect(r.entradaHistorial.motivo).toContain('3120000')
    expect(r.sub.preliquidacion!.valor_contratista).toBe(2_000_000)   // se aplica igual
    // por encima del girado → sin la marca
    const sin = patchAjustarAtomos(legacy, ['Ensayos y diagnóstico estructural'], ALCANCE_MEGACENTER, [legacy], 'x', 'u', ts, 4_000_000, true)!
    expect(sin.sobreGiro).toBe(false)
    expect(sin.entradaHistorial.motivo).not.toContain('SOBRE-GIRO')
  })
  it('átomo tomado por otra viva → lanza; sin cambio → null', () => {
    const otra = base({ id: 'a2', atomos: ['Protección de equipos y limpieza'] })
    expect(() => patchAjustarAtomos(legacy, ['Protección de equipos y limpieza'], ALCANCE_MEGACENTER, [legacy, otra], 'x', 'u', ts, 1, true)).toThrow(/ya está asignada/)
    expect(patchAjustarAtomos(legacy, legacy.atomos, ALCANCE_MEGACENTER, [legacy], 'x', 'u', ts, 5_200_000, true)).toBeNull()
  })
  it('el caso TRIARA: partir el grupo vivo — quitar UN ítem lo libera para otro contratista en el acto', () => {
    const SNAP = {
      alcance: [{ grupo: 'ENSAYOS', items: 2, subtotal: 6_367_797 }],
      items_alcance: [
        { clave: 'en3', codigo: 'NEG-EN-03', descripcion: 'Verticalidad torre A', unidad: 'glb', cantidad: 1, valor_total: 4_067_797, grupo: 'ENSAYOS' },
        { clave: 'en4', codigo: 'NEG-EN-04', descripcion: 'Verticalidad torre B', unidad: 'glb', cantidad: 1, valor_total: 2_300_000, grupo: 'ENSAYOS' },
      ],
    }
    const jairo = base({ id: 'legacy', legacy: true, atomos: ['ENSAYOS'], estado: 'anticipo_girado',
      alcance_desactualizado: { version: 4, fecha: ts, atomos_afectados: ['ENSAYOS'] },
      preliquidacion: { valor_alcance: 4_067_797, valor_contratista: 2_400_000, anticipo_pct: 50, definida_por: 'g', fecha_definicion: ts, aprobada_por: 'm', fecha_aprobacion: ts, anticipo: { fecha: ts, valor: 1_200_000, registrado_por: 'm' } } })
    const r = patchAjustarAtomos(jairo, ['en3'], SNAP, [jairo], 'NEG-EN-04 pasa a otro topógrafo', 'u', ts, 2_400_000, true)!
    expect(r.sub.atomos).toEqual(['en3'])
    expect(r.sub.atomos_nivel).toBe('item')                         // elevada a ítem
    expect(r.sub.preliquidacion!.valor_alcance).toBe(4_067_797)     // CD del ítem que queda
    expect(r.resuelveSenal).toBe(true)                              // la señal v4 se resuelve en el acto
    const despues = { ...jairo, ...r.sub, alcance_desactualizado: undefined } as AsignacionContratista
    // en4 quedó LIBRE: una asignación nueva lo toma sin pasos intermedios
    const cob = coberturaDe(SNAP, [despues])
    expect(cob.sin_asignar[0]).toMatchObject({ items_sin: 1, subtotal: 2_300_000, parcial: true })
    const nueva = construirAsignacionMulti({ id: 'c2', nombre: 'Topógrafo Dos', nit: '9', estado: 'activo' },
      ['en4'], 'todo_costo', undefined, SNAP, [despues], 'u', ts)
    expect(nueva.atomos).toEqual(['en4'])
    expect(coberturaDe(SNAP, [despues, { ...nueva, id: 'n' } as AsignacionContratista]).completa).toBe(true)
  })
})

describe('síntesis legacy — los perfiles REALES del censo (lectura dual = migración)', () => {
  const pryBase = {
    asignacion: {
      contratista_id: 'c1', contratista_nombre: 'JAIRO', contratista_documento: '79274892',
      habilitacion_snapshot: { estado: 'activo', fuente: 'f', fecha_consulta: ts },
      asignado_por: 'g', fecha: ts,
    },
    snapshot: { alcance: ALCANCE_MEGACENTER, valor_venta: 35_885_214 },
    fecha_creacion: ts,
  } as unknown as Proyecto

  it('perfil (a) — preliquidacion_definida sin anticipo (7 en prod)', () => {
    const p = { ...pryBase, preliquidacion: { valor_venta: 35_885_214, valor_contratista: 2_400_000, anticipo_pct: 50, definida_por: 'g', fecha_definicion: ts } } as Proyecto
    const a = sintetizarAsignacionLegacy(p)!
    expect(a.estado).toBe('preliquidacion_definida')
    expect(a.legacy).toBe(true)
    expect(a.preliquidacion!.valor_alcance).toBe(35_885_214)   // base ANTERIOR conservada
    expect(baseMargenDe(a)).toBe('venta_total_legacy')
    expect(a.atomos.length).toBe(4)                            // TODOS los grupos
  })
  it('perfil (b) — anticipo girado en estado AVANZADO (33 en prod: por PIEZAS, no por estado)', () => {
    const p = {
      ...pryBase,
      preliquidacion: { valor_venta: 35_885_214, valor_contratista: 2_400_000, anticipo_pct: 50, definida_por: 'g', fecha_definicion: ts, aprobada_por: 'm', fecha_aprobacion: ts, anticipo: { fecha: ts, valor: 1_200_000, registrado_por: 'm' }, salvedad: 'respaldo GG' },
      compras_reembolsos: [{ concepto: 'x', valor: 100_000, registrado_por: 'u', fecha: ts }],
      estado: 'ejecutado',   // el estado del proyecto NO decide — las piezas sí
    } as unknown as Proyecto
    const a = sintetizarAsignacionLegacy(p)!
    expect(a.estado).toBe('anticipo_girado')
    expect(a.preliquidacion!.anticipo!.valor).toBe(1_200_000)
    expect(a.preliquidacion!.salvedad).toBe('respaldo GG')
    expect(a.compras_reembolsos.length).toBe(1)                // reembolsos con dueño
  })
  it('perfil (c) — asignación sin preliquidación (creado/contratista_asignado/permisos)', () => {
    const a = sintetizarAsignacionLegacy(pryBase)!
    expect(a.estado).toBe('asignada')
    expect(a.preliquidacion).toBeUndefined()
  })
  it('sin asignación singular → null; estadoAsignacionLegacyDe por piezas', () => {
    expect(sintetizarAsignacionLegacy({ snapshot: { alcance: [] } } as unknown as Proyecto)).toBeNull()
    expect(estadoAsignacionLegacyDe({ liquidacion: {} } as Proyecto)).toBe('liquidada')
  })
  it('asignacionesDe (dual): subcolección gana; vacía → síntesis; sin nada → []', () => {
    const p = pryBase
    const sub = [base()]
    expect(asignacionesDe(p, sub)).toBe(sub)
    expect(asignacionesDe(p, [])[0].id).toBe('legacy')
    expect(asignacionesDe({ snapshot: { alcance: [] } } as unknown as Proyecto, [])).toEqual([])
  })
})

describe('resumen denormalizado + detector de desincronización (condición 1)', () => {
  const asigs = [
    base({ estado: 'anticipo_girado', preliquidacion: { valor_alcance: 1, valor_contratista: 4_000_000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts, anticipo: { fecha: ts, valor: 2_000_000, registrado_por: 'm' } } }),
    base({ id: 'a2', atomos: ['Protección de equipos y limpieza'], estado: 'preliquidacion_definida', preliquidacion: { valor_alcance: 1, valor_contratista: 1_500_000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts } }),
  ]
  it('resumen fiel: conteos, items, cobertura, anticipos', () => {
    const r = resumenAsignacionesDe(asigs, ALCANCE_MEGACENTER)
    expect(r.total).toBe(2)
    expect(r.por_estado.anticipo_girado).toBe(1)
    expect(r.items.map(i => i.valor_contratista)).toEqual([4_000_000, 1_500_000])
    expect(r.cobertura_completa).toBe(false)
    expect(r.valor_sin_costear).toBe(13_132_251 + 30_330_605)
    expect(r.anticipos_girados).toBe(1)
  })
  it('resumen que MIENTE → discrepancias visibles (jamás preferir una fuente en silencio)', () => {
    const fiel = resumenAsignacionesDe(asigs, ALCANCE_MEGACENTER)
    expect(detectarDesincronizacion(fiel, asigs, ALCANCE_MEGACENTER)).toEqual([])
    const mentiroso = { ...fiel, anticipos_girados: 0, total: 1 }
    const d = detectarDesincronizacion(mentiroso, asigs, ALCANCE_MEGACENTER)
    expect(d.length).toBeGreaterThanOrEqual(2)
    expect(detectarDesincronizacion(undefined, asigs, ALCANCE_MEGACENTER).length).toBe(1)
  })
})

describe('sub-etapas filtrables (condición 1) — cobertura total', () => {
  const conResumen = (pe: Record<string, number>, total: number, permisos?: string) => ({
    permisos: permisos ? { estado: permisos } : undefined,
    resumen_asignaciones: { ...resumenAsignacionesDe([], []), total, por_estado: pe },
  }) as Parameters<typeof subEtapaDe>[0]

  it('cada combinación cae en exactamente una sub-etapa', () => {
    expect(subEtapaDe(conResumen({}, 0))).toBe('sin_contratista')
    expect(subEtapaDe({ } as Parameters<typeof subEtapaDe>[0])).toBe('sin_contratista')
    expect(subEtapaDe(conResumen({ asignada: 1 }, 1, 'solicitado'))).toBe('permisos_en_tramite')
    expect(subEtapaDe(conResumen({ asignada: 1 }, 1))).toBe('preliquidacion_pendiente')
    expect(subEtapaDe(conResumen({ preliquidacion_definida: 1 }, 1))).toBe('por_aprobar')
    expect(subEtapaDe(conResumen({ preliquidacion_aprobada: 1 }, 1))).toBe('por_girar_anticipo')
    expect(subEtapaDe(conResumen({ anticipo_girado: 2 }, 2))).toBe('lista_para_ejecutar')
    // mixto: lo MÁS atrasado manda (una asignada pendiente pesa más que un giro hecho)
    expect(subEtapaDe(conResumen({ asignada: 1, anticipo_girado: 1 }, 2))).toBe('preliquidacion_pendiente')
    expect(SUB_ETAPAS_PREPARACION.length).toBe(7)   // +costo_propio_por_estimar (P2-4)
  })
})

describe('SB4 — sub-etapa UNIFICADA del proyecto + contadores de bandeja', () => {
  const res = (pe: Record<string, number>, total = 1) =>
    ({ ...resumenAsignacionesDe([], []), total, por_estado: pe }) as ResumenAsignaciones

  it('migrado: deriva de las asignaciones; legacy: deriva del estado — un solo filtro', () => {
    // migrado en estado "viejo" contratista_asignado con una asignación definida:
    expect(subEtapaProyectoDe({ estado: 'contratista_asignado', resumen_asignaciones: res({ preliquidacion_definida: 1 }) } as never)).toBe('por_aprobar')
    // legacy sin resumen — el estado del padre manda:
    expect(subEtapaProyectoDe({ estado: 'creado' } as never)).toBe('sin_contratista')
    expect(subEtapaProyectoDe({ estado: 'contratista_asignado' } as never)).toBe('preliquidacion_pendiente')
    expect(subEtapaProyectoDe({ estado: 'permisos_en_tramite' } as never)).toBe('permisos_en_tramite')
    expect(subEtapaProyectoDe({ estado: 'preliquidacion_definida' } as never)).toBe('por_aprobar')
    expect(subEtapaProyectoDe({ estado: 'preliquidacion_aprobada' } as never)).toBe('por_girar_anticipo')
    expect(subEtapaProyectoDe({ estado: 'anticipo_girado' } as never)).toBe('lista_para_ejecutar')
    // fuera de preparación → null (no ensucia bandejas de ejecución/cierre)
    expect(subEtapaProyectoDe({ estado: 'en_ejecucion' } as never)).toBeNull()
    expect(subEtapaProyectoDe({ estado: 'cerrado' } as never)).toBeNull()
    // TODO estado de preparación produce sub-etapa (cobertura total)
    for (const e of ESTADOS_PREPARACION_PROYECTO) {
      expect(subEtapaProyectoDe({ estado: e } as never)).not.toBeNull()
    }
  })
  it('bandeja administrativa: por aprobar / por girar se cuentan del resumen', () => {
    const p = { resumen_asignaciones: res({ preliquidacion_definida: 2, preliquidacion_aprobada: 1 }, 3) }
    expect(asignacionesPorAprobar(p)).toBe(2)
    expect(asignacionesPorGirar(p)).toBe(1)
    expect(asignacionesPorAprobar({})).toBe(0)   // legacy → 0 (su vía es el estado)
    expect(asignacionesPorGirar({})).toBe(0)
  })
})

describe('máquina v2 y derivados', () => {
  it('mapearEstadoV2: económicos → en_preparacion; liquidado → puente por pago', () => {
    for (const e of ['contratista_asignado', 'permisos_en_tramite', 'preliquidacion_definida', 'preliquidacion_aprobada', 'anticipo_girado'])
      expect(mapearEstadoV2(e)).toBe('en_preparacion')
    expect(mapearEstadoV2('ejecutado')).toBe('ejecutado')
    expect(mapearEstadoV2('liquidado_contratista', { pago_cliente: {} } as Proyecto)).toBe('pagado_cliente')
    expect(mapearEstadoV2('liquidado_contratista', {} as Proyecto)).toBe('facturado')
  })
  it('asignacionesLiquidadas: todas liquidadas o canceladas-sin-saldo; vacío → false', () => {
    expect(asignacionesLiquidadas([])).toBe(false)
    expect(asignacionesLiquidadas([base({ estado: 'liquidada' })])).toBe(true)
    expect(asignacionesLiquidadas([base({ estado: 'liquidada' }), base({ id: 'a2', estado: 'cancelada', cancelacion: { fecha: ts, por: 'u', motivo: 'x', incurrido: { anticipo: 0, reembolsos: 0, total: 0 } } })])).toBe(true)
    expect(asignacionesLiquidadas([base({ estado: 'cancelada', cancelacion: { fecha: ts, por: 'u', motivo: 'x', incurrido: { anticipo: 1, reembolsos: 0, total: 1 } } })])).toBe(false)
    expect(asignacionesLiquidadas([base({ estado: 'anticipo_girado' })])).toBe(false)
  })
  it('costo presupuestado por modalidad; costo de contratistas con reembolsos; canceladas fuera', () => {
    const a1 = base({ estado: 'anticipo_girado', modalidad: 'solo_mano_obra', valor_materiales: 800_000, preliquidacion: { valor_alcance: 1, valor_contratista: 4_000_000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts }, compras_reembolsos: [{ concepto: 'x', valor: 100_000, registrado_por: 'u', fecha: ts }] })
    const a2 = base({ id: 'a2', estado: 'preliquidacion_definida', preliquidacion: { valor_alcance: 1, valor_contratista: 1_500_000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts } })
    const cancelada = base({ id: 'a3', estado: 'cancelada', preliquidacion: { valor_alcance: 1, valor_contratista: 9_999_999, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts } })
    expect(costoPresupuestadoAsignaciones([a1, a2, cancelada])).toBe(4_800_000 + 1_500_000)
    expect(costoContratistasDe([a1, a2, cancelada])).toBe(4_100_000 + 1_500_000)
  })
  it('transiciones: terminales duros y cancelada→liquidada como única reentrada', () => {
    expect(TRANSICIONES_ASIGNACION.liquidada).toEqual([])
    expect(TRANSICIONES_ASIGNACION.cancelada).toEqual(['liquidada'])
    for (const e of ESTADOS_ASIGNACION) expect(TRANSICIONES_ASIGNACION[e]).toBeDefined()
  })
  it('patchResolverSenal exige señal y motivo — y CONGELA el desfase descartado (agregado 2)', () => {
    expect(patchResolverSenal(base(), ALCANCE_MEGACENTER, 0, 'x', 'u', ts)).toBeNull()
    const preSenal = { valor_alcance: 4_000_000, base_margen: 'cd_atomos' as const, valor_contratista: 1, anticipo_pct: 50, definida_por: 'g', fecha_definicion: ts }
    const con = base({ preliquidacion: preSenal, alcance_desactualizado: { version: 5, fecha: ts, atomos_afectados: [] } })
    const r = patchResolverSenal(con, ALCANCE_MEGACENTER, 0, 'no toca este alcance', 'u', ts)!
    expect(r.entradaHistorial.motivo).toMatch(/CONFIRMADA/)
    // base cd_atomos: registrado 4.000.000 vs CD vigente de Ensayos 6.463.735
    // → desfase −2.463.735 CONGELADO en la traza (un descarte de $2,4M no
    // puede quedar idéntico a uno de $12.000)
    expect(r.desfase).toBe(4_000_000 - 6_463_735)
    expect(r.entradaHistorial.motivo).toContain('desfase DESCARTADO: 2463735')
    // base venta_total_legacy compara contra la VENTA vigente
    const leg = base({ legacy: true,
      preliquidacion: { ...preSenal, base_margen: undefined } as never,
      alcance_desactualizado: { version: 2, fecha: ts, atomos_afectados: [] } })
    const rl = patchResolverSenal(leg, ALCANCE_MEGACENTER, 5_000_000, 'ok', 'u', ts)!
    expect(rl.desfase).toBe(4_000_000 - 5_000_000)
  })
  it('separarSenales: operativas vs facturadas por el contador del resumen (condición 3)', () => {
    const px = (estado: string, n: number) => ({ estado, resumen_asignaciones: { alcance_desactualizado: n } }) as never
    const r = separarSenales([px('en_ejecucion', 1), px('facturado', 1), px('facturado', 0), px('creado', 2)])
    expect(r.operativas.map((p: { estado: string }) => p.estado)).toEqual(['en_ejecucion', 'creado'])
    expect(r.facturadas.map((p: { estado: string }) => p.estado)).toEqual(['facturado'])
  })
  it('diasSenal + umbral nombrado', () => {
    const hace20 = Timestamp.fromMillis(Date.now() - 20 * 86_400_000)
    expect(diasSenal(hace20)).toBe(20)
    expect(diasSenal(hace20) > UMBRAL_SENAL_ALCANCE_DIAS).toBe(true)
  })
  it('atomosTomados excluye canceladas', () => {
    expect(atomosTomados([base({ estado: 'cancelada' })]).size).toBe(0)
    expect(atomosTomados([base()]).size).toBe(1)
  })
})

// ═══ 17-sep — barrido post-P2-2: reembolso CON DUEÑO + contador por liquidar ═══
import { patchAgregarReembolso } from '../asignacion'
import { asignacionesPorLiquidar } from '../proyecto'

describe('patchAgregarReembolso — el reembolso pertenece a UNA asignación', () => {
  const compra = { concepto: 'tornillería', valor: 150_000, registrado_por: 'u', fecha: ts }
  it('viva de contratista → APPEND al sub (jamás al padre) + historial', () => {
    const a = base({ estado: 'anticipo_girado', compras_reembolsos: [{ concepto: 'previa', valor: 50_000, registrado_por: 'u', fecha: ts }] })
    const r = patchAgregarReembolso(a, compra)
    expect(r).not.toBeNull()
    expect(r!.sub.compras_reembolsos).toHaveLength(2)
    expect(r!.sub.compras_reembolsos![1].concepto).toBe('tornillería')
    expect(r!.entradaHistorial.motivo).toContain('ESTA asignación')
  })
  it('liquidada → null (conciliación cerrada) · cancelada → null (incurrido congelado)', () => {
    expect(patchAgregarReembolso(base({ estado: 'liquidada' }), compra)).toBeNull()
    expect(patchAgregarReembolso(base({ estado: 'cancelada' }), compra)).toBeNull()
  })
  it('administración directa → null (no hay pago a tercero que reconocer)', () => {
    expect(patchAgregarReembolso(base({ tipo: 'administracion_directa', estado: 'estimada' }), compra)).toBeNull()
  })
  it('valida el dato: concepto vacío o valor ≤ 0 → null', () => {
    expect(patchAgregarReembolso(base({ estado: 'anticipo_girado' }), { ...compra, concepto: '  ' })).toBeNull()
    expect(patchAgregarReembolso(base({ estado: 'anticipo_girado' }), { ...compra, valor: 0 })).toBeNull()
  })
})

describe('asignacionesPorLiquidar — la acción de la bandeja en migrados (arreglo #1)', () => {
  const res = (por_estado: Record<string, number>, total: number) =>
    ({ resumen_asignaciones: { total, por_estado } } as unknown as Pick<Proyecto, 'resumen_asignaciones'>)
  it('vivas sin liquidar = total − liquidadas − canceladas', () => {
    expect(asignacionesPorLiquidar(res({ anticipo_girado: 2, liquidada: 1 }, 3))).toBe(2)
    expect(asignacionesPorLiquidar(res({ liquidada: 2, cancelada: 1 }, 3))).toBe(0)
  })
  it('sin resumen (legacy) → 0: el modal del padre sigue siendo su camino', () => {
    expect(asignacionesPorLiquidar({} as Pick<Proyecto, 'resumen_asignaciones'>)).toBe(0)
  })
})

// ═══ 21-sep — 3a/3b fuera de P2-3: evaluación por contratista + singular restaurado ═══
import { patchEvaluarContratista, elegirSingular, construirSingularDesde } from '../asignacion'
import { completitudCierre } from '../proyecto'

describe('patchEvaluarContratista — reevaluación de proveedores POR contratista (3a)', () => {
  const pj = { calidad: 5, cumplimiento: 4, sst: 5, documentacion: 4 } as const
  it('viva de contratista con 4 puntajes → evaluación con promedio + historial', () => {
    const r = patchEvaluarContratista(base({ estado: 'anticipo_girado' }), pj, 'buen trabajo', 'u', ts)
    expect(r).not.toBeNull()
    expect(r!.evaluacion.promedio).toBe(4.5)
    expect(r!.sub.evaluacion_contratista?.comentario).toBe('buen trabajo')
  })
  it('directa → null (NEG no se reevalúa a sí misma) · cancelada → null · ya evaluada → null', () => {
    expect(patchEvaluarContratista(base({ tipo: 'administracion_directa', estado: 'estimada' }), pj, undefined, 'u', ts)).toBeNull()
    expect(patchEvaluarContratista(base({ estado: 'cancelada' }), pj, undefined, 'u', ts)).toBeNull()
    const ya = base({ estado: 'liquidada', evaluacion_contratista: { criterios: pj, promedio: 4.5, evaluado_por: 'u', fecha: ts } as never })
    expect(patchEvaluarContratista(ya, pj, undefined, 'u', ts)).toBeNull()
  })
  it('puntaje faltante → null (evidencia completa o nada)', () => {
    expect(patchEvaluarContratista(base({ estado: 'anticipo_girado' }), { calidad: 5 }, undefined, 'u', ts)).toBeNull()
  })
})

describe('resumen — contadores de evaluación (el hito de cierre los consume)', () => {
  it('evaluables excluye directas y canceladas; evaluados cuenta las que tienen evaluación', () => {
    const r = resumenAsignacionesDe([
      base({ id: 'a', estado: 'liquidada', evaluacion_contratista: { criterios: { calidad: 5, cumplimiento: 5, sst: 5, documentacion: 5 }, promedio: 5, evaluado_por: 'u', fecha: ts } as never }),
      base({ id: 'b', estado: 'anticipo_girado', atomos: ['Apertura de grietas o fisuras'] }),
      base({ id: 'c', estado: 'cancelada', atomos: [] }),
      base({ id: 'd', tipo: 'administracion_directa', estado: 'estimada', atomos: ['Protección de equipos y limpieza'] }),
    ], ALCANCE_MEGACENTER)
    expect(r.contratistas_evaluables).toBe(2)
    expect(r.contratistas_evaluados).toBe(1)
  })
  it('completitudCierre multi: hito ✓ solo con TODOS evaluados', () => {
    const con = (evaluados: number) => completitudCierre({
      resumen_asignaciones: { contratistas_evaluables: 2, contratistas_evaluados: evaluados } as never,
    }).find(i => i.clave === 'evaluacion_contratista')!.ok
    expect(con(1)).toBe(false)
    expect(con(2)).toBe(true)
    // sin resumen ni singular → pendiente (legacy intacto)
    expect(completitudCierre({}).find(i => i.clave === 'evaluacion_contratista')!.ok).toBe(false)
  })
})

describe('singular restaurado (3b/3c — restauración deliberada, no diseño final)', () => {
  it('elegirSingular: primera NO histórica NO cancelada por fecha; históricas jamás', () => {
    const h = base({ id: 'h', registro_historico: { motivo: 'x', registrado_por: 'u', fecha: ts }, estado: 'liquidada', fecha_creacion: Timestamp.fromMillis(1) })
    const c = base({ id: 'c', estado: 'cancelada', fecha_creacion: Timestamp.fromMillis(2) })
    const v1 = base({ id: 'v1', fecha_creacion: Timestamp.fromMillis(3) })
    const v2 = base({ id: 'v2', contratista_nombre: 'OTRO', fecha_creacion: Timestamp.fromMillis(4), atomos: [] })
    expect(elegirSingular([h, c, v1, v2])?.id).toBe('v1')
    expect(elegirSingular([h, c, v1, v2], 'v1')?.id).toBe('v2')  // el borde del cancelar
    expect(elegirSingular([h, c])).toBeNull()
    // una DIRECTA sí califica: es quien ejecuta la obra
    const d = base({ id: 'd', tipo: 'administracion_directa', fecha_creacion: Timestamp.fromMillis(5) })
    expect(elegirSingular([h, d])?.id).toBe('d')
  })
  it('construirSingularDesde: shape exacto de F2.1.b (sin campos extra del sub)', () => {
    const s = construirSingularDesde(base({ contratista_documento: '123' }))
    expect(s).toEqual({
      contratista_id: 'c7DH', contratista_nombre: 'HECTOR', contratista_documento: '123',
      habilitacion_snapshot: { estado: 'activo', fuente: 'x', fecha_consulta: ts },
      asignado_por: 'u', fecha: ts,
    })
    expect('atomos' in s).toBe(false)
  })
})
