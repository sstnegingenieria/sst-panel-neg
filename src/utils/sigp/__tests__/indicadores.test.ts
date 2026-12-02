import { describe, it, expect } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import {
  semaforoPlan, semaforoCalidad, semaforoPresupuesto, semaforoSst,
  indPlanTrabajo, indCalidad, indPresupuesto, indSatisfaccion, indSst,
  proyectosPorEstado, preventivosDelMes, ultimosPeriodos, enPeriodo,
  utilidadRealDe, indMargenReal,
} from '../indicadores'
import type { Proyecto } from '../../../types/sigp/proyecto'
import type { Solicitud } from '../../../types/sigp/solicitud'

const P: { anio: number; mes: number } = { anio: 2026, mes: 7 }
const tsJul = Timestamp.fromDate(new Date('2026-07-15T12:00:00'))
const tsJun = Timestamp.fromDate(new Date('2026-06-15T12:00:00'))

const proyecto = (over: Partial<Proyecto>): Proyecto => ({
  id: 'x', consecutivo: 'PRY-2026-001', origen: 'cotizacion',
  snapshot: { cliente: 'C', asunto: 'A', valor_venta: 100, esquema_tributario: 'iva_pleno', alcance: [], total_items: 0 },
  estado: 'en_ejecucion', historial: [], creado_por: 'u', fecha_creacion: tsJul,
  ...over,
} as Proyecto)

describe('semáforos (metas de la caracterización)', () => {
  it('plan 80–100 verde; presupuesto 90–110 verde con ámbar simétrico; SST ≥95', () => {
    expect(semaforoPlan(85)).toBe('verde')
    expect(semaforoPlan(70)).toBe('ambar')
    expect(semaforoPlan(50)).toBe('rojo')
    expect(semaforoCalidad(92)).toBe('verde')
    expect(semaforoCalidad(80)).toBe('ambar')
    expect(semaforoCalidad(60)).toBe('rojo')
    expect(semaforoPresupuesto(100)).toBe('verde')
    expect(semaforoPresupuesto(85)).toBe('ambar')
    expect(semaforoPresupuesto(115)).toBe('ambar')
    expect(semaforoPresupuesto(130)).toBe('rojo')
    expect(semaforoPresupuesto(60)).toBe('rojo')
    expect(semaforoSst(96)).toBe('verde')
    expect(semaforoSst(90)).toBe('ambar')
    expect(semaforoSst(80)).toBe('rojo')
  })
})

describe('indicadores oficiales', () => {
  it('ind1 — actividades ejecutadas/programadas sobre proyectos en gestión', () => {
    const ps = [
      proyecto({ actividades_plan: [{ nombre: 'a', ejecutada: true }, { nombre: 'b', ejecutada: false }] }),
      proyecto({ id: 'y', actividades_plan: [{ nombre: 'c', ejecutada: true }] }),
      // cerrado: NO cuenta
      proyecto({ id: 'z', estado: 'cerrado', actividades_plan: [{ nombre: 'd', ejecutada: false }] }),
    ]
    const r = indPlanTrabajo(ps)
    expect(r.numerador).toBe(2)
    expect(r.denominador).toBe(3)
    expect(r.valor).toBeCloseTo(66.67, 1)
    expect(r.semaforo).toBe('ambar')
  })

  it('ind1 — sin planes → sin datos', () => {
    expect(indPlanTrabajo([proyecto({})]).valor).toBeNull()
  })

  it('ind2 — entregas del periodo con calificación ≥4', () => {
    const ps = [
      proyecto({ entrega: { fecha: tsJul, registrada_por: 'u', calificacion_calidad: 5 } }),
      proyecto({ id: 'y', entrega: { fecha: tsJul, registrada_por: 'u', calificacion_calidad: 3 } }),
      // de otro mes: NO cuenta en julio
      proyecto({ id: 'z', entrega: { fecha: tsJun, registrada_por: 'u', calificacion_calidad: 5 } }),
    ]
    const r = indCalidad(ps, P)
    expect(r.numerador).toBe(1)
    expect(r.denominador).toBe(2)
    expect(r.valor).toBe(50)
    expect(r.semaforo).toBe('rojo')
    // junio solo tiene la de 5/5 → 100 %
    expect(indCalidad(ps, { anio: 2026, mes: 6 }).valor).toBe(100)
  })

  it('ind3 — caso limpio todo_costo: 665/700 = 95 % verde (la VENTA no entra)', () => {
    // La venta (1000) está presente y demostradamente NO participa: el
    // presupuesto es el costo pactado (valor_contratista en todo_costo).
    // Gate C3 (02-ago): el manual histórico solo entra desde 'ejecutado'.
    const ps = [
      proyecto({
        estado: 'ejecutado',
        snapshot: { cliente: 'C', asunto: 'A', valor_venta: 1000, esquema_tributario: 'iva_pleno', alcance: [], total_items: 0 },
        preliquidacion: { valor_venta: 1000, valor_venta_antes_iva: 1000, valor_contratista: 700, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul, costo_ejecutado: 665 },
      }),
    ]
    const r = indPresupuesto(ps, {})
    expect(r.valor).toBe(95)
    expect(r.semaforo).toBe('verde')
    // sin costo ejecutado ni compras → sin datos
    expect(indPresupuesto([proyecto({})], {}).valor).toBeNull()
  })

  it('ind3 — solo_mano_obra suma los materiales al presupuesto: 950/(700+300) = 95 % verde', () => {
    const ps = [
      proyecto({
        estado: 'ejecutado',
        snapshot: { cliente: 'C', asunto: 'A', valor_venta: 1500, esquema_tributario: 'iva_pleno', alcance: [], total_items: 0 },
        preliquidacion: {
          valor_venta: 1500, valor_contratista: 700, anticipo_pct: 50,
          modalidad_contratista: 'solo_mano_obra', valor_materiales: 300,
          definida_por: 'u', fecha_definicion: tsJul, costo_ejecutado: 950,
        },
      }),
    ]
    const r = indPresupuesto(ps, {})
    expect(r.valor).toBe(95)
    expect(r.semaforo).toBe('verde')
  })

  it('ind3 — >100 % es un resultado de negocio LEGÍTIMO (sobrecosto real), no un bug', () => {
    const conEjecutado = (costo: number) => [
      proyecto({
        estado: 'ejecutado',
        snapshot: { cliente: 'C', asunto: 'A', valor_venta: 1000, esquema_tributario: 'iva_pleno', alcance: [], total_items: 0 },
        preliquidacion: { valor_venta: 1000, valor_venta_antes_iva: 1000, valor_contratista: 700, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul, costo_ejecutado: costo },
      }),
    ]
    // 840/700 = 120 % → ámbar (110–120]; 910/700 = 130 % → rojo
    expect(indPresupuesto(conEjecutado(840), {})).toMatchObject({ valor: 120, semaforo: 'ambar' })
    expect(indPresupuesto(conEjecutado(910), {})).toMatchObject({ valor: 130, semaforo: 'rojo' })
  })

  it('ind3 — agregado mixto de modalidades: (950+1050)/(1000+1000) = 100 % verde', () => {
    const ps = [
      proyecto({
        estado: 'ejecutado',
        snapshot: { cliente: 'C', asunto: 'A', valor_venta: 1400, esquema_tributario: 'iva_pleno', alcance: [], total_items: 0 },
        preliquidacion: { valor_venta: 1400, valor_contratista: 1000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul, costo_ejecutado: 950 },
      }),
      proyecto({
        id: 'y', estado: 'ejecutado',
        snapshot: { cliente: 'C', asunto: 'B', valor_venta: 1500, esquema_tributario: 'iva_pleno', alcance: [], total_items: 0 },
        preliquidacion: {
          valor_venta: 1500, valor_contratista: 700, anticipo_pct: 50,
          modalidad_contratista: 'solo_mano_obra', valor_materiales: 300,
          definida_por: 'u', fecha_definicion: tsJul, costo_ejecutado: 1050,
        },
      }),
    ]
    const r = indPresupuesto(ps, {})
    expect(r.valor).toBe(100)
    expect(r.semaforo).toBe('verde')
    expect(r.numerador).toBe(2000)
    expect(r.denominador).toBe(2000)
  })

  it('ind3 — sin manual, las compras reales (C3) alimentan el derivado: 1050/1000 = 105 % verde', () => {
    const ps = [
      proyecto({
        id: 'c1', estado: 'ejecutado',
        snapshot: { cliente: 'C', asunto: 'A', valor_venta: 1500, esquema_tributario: 'iva_pleno', alcance: [], total_items: 0 },
        preliquidacion: { valor_venta: 1500, valor_contratista: 1000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul },
      }),
    ]
    const r = indPresupuesto(ps, { c1: 50 })
    expect(r.valor).toBe(105)
    expect(r.semaforo).toBe('verde')
    expect(r.numerador).toBe(1050)
    expect(r.denominador).toBe(1000)
  })

  it('ind3 — proyecto que NO alcanzó "ejecutado" se excluye aunque tenga compras reales', () => {
    const ps = [
      proyecto({
        id: 'c2', estado: 'en_ejecucion',
        snapshot: { cliente: 'C', asunto: 'A', valor_venta: 1500, esquema_tributario: 'iva_pleno', alcance: [], total_items: 0 },
        preliquidacion: { valor_venta: 1500, valor_contratista: 1000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul },
      }),
    ]
    expect(indPresupuesto(ps, { c2: 500 }).valor).toBeNull()
  })

  it('ind4 — encuestas del periodo ≥4', () => {
    const ps = [
      proyecto({ evaluacion_cliente: { satisfaccion: 5, fecha: tsJul, por: 'u' } }),
      proyecto({ id: 'y', evaluacion_cliente: { satisfaccion: 4, fecha: tsJul, por: 'u' } }),
    ]
    const r = indSatisfaccion(ps, P)
    expect(r.valor).toBe(100)
    expect(r.semaforo).toBe('verde')
  })

  it('ind5 — manual: null → sin datos; valor → semáforo SST', () => {
    expect(indSst(null).valor).toBeNull()
    expect(indSst(96).semaforo).toBe('verde')
    expect(indSst(80).semaforo).toBe('rojo')
  })
})

describe('capa operativa', () => {
  it('agrupa proyectos por estado y cuenta preventivos del mes', () => {
    const ps = [
      proyecto({}), proyecto({ id: 'y' }),
      proyecto({ id: 'p1', origen: 'preventivo', estado: 'en_ejecucion' }),
      proyecto({
        id: 'p2', origen: 'preventivo', estado: 'ejecutado',
        entregables_ihs: {
          inventario_antenas: { estado: 'diligenciado' },
          linea_vida: { estado: 'diligenciado' },
          torque: { estado: 'diligenciado' },
        },
      }),
    ]
    expect(proyectosPorEstado(ps)['en_ejecucion']).toBe(3)
    const sols = [
      { tipo: 'preventivo', estado: 'aceptada', fecha_creacion: tsJul },
      { tipo: 'preventivo', estado: 'recibida', fecha_creacion: tsJul },
      { tipo: 'preventivo', estado: 'aceptada', fecha_creacion: tsJun },  // otro mes
    ] as unknown as Solicitud[]
    const r = preventivosDelMes(sols, ps, P)
    expect(r.programados).toBe(2)
    expect(r.ejecutados).toBe(1)
    expect(r.aceptados).toBe(1)
    expect(r.pendientes).toBe(1)
    expect(r.enEjecucion).toBe(1)
    expect(r.entregablesOk).toBe(1)
  })

  it('ultimosPeriodos cruza el cambio de año y enPeriodo filtra por mes', () => {
    const per = ultimosPeriodos({ anio: 2026, mes: 2 }, 4)
    expect(per).toEqual([
      { anio: 2025, mes: 11 }, { anio: 2025, mes: 12 }, { anio: 2026, mes: 1 }, { anio: 2026, mes: 2 },
    ])
    expect(enPeriodo(tsJul, P)).toBe(true)
    expect(enPeriodo(tsJun, P)).toBe(false)
    expect(enPeriodo(undefined, P)).toBe(false)
  })
})

describe('utilidadRealDe / indMargenReal — indicador OPERATIVO "Margen real" (no ISO)', () => {
  it('utilidadRealDe: null si no alcanzó ejecutado o sin preliquidación; con datos = venta − costo ejecutado', () => {
    const noEjecutado = proyecto({
      estado: 'en_ejecucion',
      preliquidacion: { valor_venta: 1000, valor_venta_antes_iva: 1000, valor_contratista: 700, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul },
    })
    expect(utilidadRealDe(noEjecutado, 0)).toBeNull()

    const sinPreliquidacion = proyecto({ estado: 'ejecutado' })
    expect(utilidadRealDe(sinPreliquidacion, 0)).toBeNull()

    const conDatos = proyecto({
      estado: 'ejecutado',
      preliquidacion: { valor_venta: 1000, valor_venta_antes_iva: 1000, valor_contratista: 700, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul, costo_ejecutado: 650 },
    })
    expect(utilidadRealDe(conDatos, 0)).toBe(350)
  })

  it('agregación de 2 proyectos (uno manual histórico, uno derivado de compras): margen = Σutilidad/Σventa', () => {
    const ps = [
      proyecto({
        id: 'a', estado: 'ejecutado',
        preliquidacion: { valor_venta: 1000, valor_venta_antes_iva: 1000, valor_contratista: 700, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul, costo_ejecutado: 650 },
      }),
      proyecto({
        id: 'b', estado: 'ejecutado',
        preliquidacion: { valor_venta: 2000, valor_venta_antes_iva: 2000, valor_contratista: 1200, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul },
      }),
    ]
    // a (manual): utilidad = 1000 − 650 = 350. b (derivado): ce = 1200 + 200 = 1400 → utilidad = 2000 − 1400 = 600.
    const r = indMargenReal(ps, { b: 200 }, null)
    expect(r.utilidad).toBe(950)
    expect(r.venta).toBe(3000)
    expect(r.proyectos).toBe(2)
    expect(r.valor).toBeCloseTo((950 / 3000) * 100, 6)
  })

  it('proyecto que NO alcanzó "ejecutado" se excluye aunque tenga compras', () => {
    const ps = [proyecto({
      id: 'c', estado: 'en_ejecucion',
      preliquidacion: { valor_venta: 1000, valor_venta_antes_iva: 1000, valor_contratista: 700, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul },
    })]
    const r = indMargenReal(ps, { c: 500 }, null)
    expect(r.valor).toBeNull()
    expect(r.proyectos).toBe(0)
  })

  it('proyecto sin preliquidación se excluye', () => {
    const ps = [proyecto({ id: 'd', estado: 'ejecutado' })]
    expect(indMargenReal(ps, {}, null).valor).toBeNull()
  })

  it('matriz del semáforo con meta 20: 25→verde, 17→ambar, 10→rojo, negativo→rojo', () => {
    const conMargen = (venta: number, costo: number) => [proyecto({
      id: 'x', estado: 'ejecutado',
      preliquidacion: { valor_venta: venta, valor_venta_antes_iva: venta, valor_contratista: costo, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul, costo_ejecutado: costo },
    })]
    expect(indMargenReal(conMargen(1000, 750), {}, 20).semaforo).toBe('verde')  // margen 25
    expect(indMargenReal(conMargen(1000, 830), {}, 20).semaforo).toBe('ambar') // margen 17
    expect(indMargenReal(conMargen(1000, 900), {}, 20).semaforo).toBe('rojo')  // margen 10
    expect(indMargenReal(conMargen(1000, 1100), {}, 20).semaforo).toBe('rojo') // margen −10
  })

  it('sin meta configurada → semaforo null aunque el valor esté presente', () => {
    const ps = [proyecto({
      id: 'e', estado: 'ejecutado',
      preliquidacion: { valor_venta: 1000, valor_venta_antes_iva: 1000, valor_contratista: 700, anticipo_pct: 50, definida_por: 'u', fecha_definicion: tsJul, costo_ejecutado: 650 },
    })]
    const r = indMargenReal(ps, {}, null)
    expect(r.valor).not.toBeNull()
    expect(r.semaforo).toBeNull()
  })

  it('sin entradas que entren (ninguno ejecutado+con preliquidación) → valor null', () => {
    expect(indMargenReal([], {}, 20).valor).toBeNull()
    expect(indMargenReal([proyecto({ id: 'f' })], {}, 20)).toMatchObject({ valor: null, utilidad: 0, venta: 0, proyectos: 0 })
  })
})
