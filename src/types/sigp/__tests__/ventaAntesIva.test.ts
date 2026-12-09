// Corrección 01-dic-2026: utilidad y margen sobre la venta ANTES de IVA.
// ORÁCULO = PRY-2026-059 (datos reales de producción, leídos con la llave
// de lectura): v4 iva_pleno con costos_directos = base_iva = 25.914.730,
// iva = 4.923.799, total = 30.838.529 (= snapshot.valor_venta);
// valor_contratista = 20.011.370. El margen REAL es 22,78% ($5.903.360) —
// la base con IVA daba 35,1%, contando la plata de la DIAN como utilidad.
import { describe, it, expect } from 'vitest'
import {
  ventaAntesIvaDe, utilidadDe, margenPctDe, utilidadEsperadaDe,
  margenEsperadoPctDe, contratistaDesdeMargen, construirSnapshotProyecto,
} from '../proyecto'
import type { Proyecto } from '../proyecto'
import { ventaBaseDe, utilidadRealDe, indMargenReal } from '../../../utils/sigp/indicadores'

// ── El caso oráculo ──
const TOTALES_059 = { costos_directos: 25_914_730, base_iva: 25_914_730, iva: 4_923_799, total: 30_838_529 }
const PRE_059 = {
  valor_venta: 30_838_529,            // total CON IVA (como se congela desde F2.1.a)
  valor_venta_antes_iva: 25_914_730,  // la base nueva
  valor_contratista: 20_011_370,
  anticipo_pct: 50,
}

describe('ventaAntesIvaDe', () => {
  it('versión iva_pleno: total − iva (oráculo PRY-2026-059)', () => {
    expect(ventaAntesIvaDe({ totales: TOTALES_059 })).toBe(25_914_730)
  })
  it('versión AIU del lado del cliente: total − iva = CD + A + I + U (el IVA va SOLO sobre la U)', () => {
    const totales = {
      costos_directos: 20_000_000, admin: 1_600_000, imprevistos: 400_000,
      utilidad: 1_000_000, base_iva: 1_000_000, iva: 190_000, total: 23_190_000,
    }
    expect(ventaAntesIvaDe({ totales })).toBe(23_000_000)   // CD+A+I+U, sin el IVA de la U
  })
  it('snapshot con la base congelada → el campo; histórico sin él → null (se deriva de la versión, jamás se adivina)', () => {
    expect(ventaAntesIvaDe({ valor_venta: 30_838_529, valor_venta_antes_iva: 25_914_730 })).toBe(25_914_730)
    expect(ventaAntesIvaDe({ valor_venta: 30_838_529 })).toBeNull()
  })
})

describe('camino PADRE (utilidadDe / margenPctDe / palanca) con el oráculo', () => {
  it('utilidad $5.903.360 y margen 22,78% — idénticos a los del camino por asignación (base CD)', () => {
    expect(utilidadDe(PRE_059)).toBe(5_903_360)
    expect(margenPctDe(PRE_059)).toBeCloseTo(22.78, 2)
    // El camino POR ASIGNACIÓN calcula contra el CD de los átomos (sin IVA):
    // en iva_pleno CD = base → MISMO número por construcción.
    const margenAsignacion = ((25_914_730 - 20_011_370) / 25_914_730) * 100
    expect(margenPctDe(PRE_059)).toBeCloseTo(margenAsignacion, 10)
  })
  it('utilidad/margen ESPERADOS usan la misma base (modalidad todo_costo)', () => {
    expect(utilidadEsperadaDe(PRE_059)).toBe(5_903_360)
    expect(margenEsperadoPctDe(PRE_059)).toBeCloseTo(22.78, 2)
  })
  it('la palanca es inversa exacta sobre la base antes de IVA', () => {
    const m = margenPctDe(PRE_059)
    expect(contratistaDesdeMargen(25_914_730, m)).toBeCloseTo(20_011_370, 0)
  })
  it('histórico SIN base congelada: fallback documentado al valor_venta (no se reescribe el registro)', () => {
    const { valor_venta_antes_iva: _b, ...historico } = PRE_059
    expect(utilidadDe(historico)).toBe(30_838_529 - 20_011_370)   // el comportamiento viejo, solo como último recurso
  })
})

describe('indicador «Margen real» (ventaBaseDe / utilidadRealDe / indMargenReal)', () => {
  const migrado059 = {
    id: 'p059', estado: 'ejecutado',
    snapshot: { valor_venta: 30_838_529, valor_venta_antes_iva: 25_914_730 },
    resumen_asignaciones: {
      total: 1, cobertura_completa: true, alcance_desactualizado: 0,
      costo_contratistas: 20_011_370, costo_ejecutado_manual: 0, costo_presupuestado: 20_011_370,
    },
  } as unknown as Proyecto

  it('oráculo migrado: venta base 25.914.730, utilidad real 5.903.360, agregado 22,78%', () => {
    expect(ventaBaseDe(migrado059)).toBe(25_914_730)
    expect(utilidadRealDe(migrado059, 0)).toBe(5_903_360)
    const r = indMargenReal([migrado059], {}, null)
    expect(r.valor).toBeCloseTo(22.78, 2)
    expect(r.utilidad).toBe(5_903_360)
    expect(r.venta).toBe(25_914_730)
  })
  it('snapshot histórico sin base y sin derivación → FUERA del margen (jamás un número con IVA adentro)', () => {
    const legacy = { ...migrado059, snapshot: { valor_venta: 30_838_529 } } as unknown as Proyecto
    expect(ventaBaseDe(legacy)).toBeNull()
    expect(utilidadRealDe(legacy, 0)).toBeNull()
    expect(indMargenReal([legacy], {}, null).valor).toBeNull()
  })
  it('preventivo: la venta de matriz YA es sin IVA — entra tal cual', () => {
    const prev = {
      ...migrado059, origen: 'preventivo',
      snapshot: { valor_venta: 2_638_083 },
    } as unknown as Proyecto
    expect(ventaBaseDe(prev)).toBe(2_638_083)
  })
  it('camino legacy (preliquidación padre) usa su base congelada', () => {
    const legacyPadre = {
      id: 'pl', estado: 'ejecutado',
      snapshot: { valor_venta: 30_838_529 },
      preliquidacion: { ...PRE_059 },
    } as unknown as Proyecto
    expect(ventaBaseDe(legacyPadre)).toBe(25_914_730)
    // costoEjecutadoDe legacy = valor_contratista (+compras+reembolsos=0)
    expect(utilidadRealDe(legacyPadre, 0)).toBe(5_903_360)
  })
})

describe('construirSnapshotProyecto congela la base', () => {
  it('valor_venta = total (con IVA) y valor_venta_antes_iva = total − iva', () => {
    const snap = construirSnapshotProyecto(
      { asunto: 'Oráculo 059' },
      { items: [], totales: TOTALES_059, esquema: 'iva_pleno' },
      'CLIENTE', '900.000.000-1',
    )
    expect(snap.valor_venta).toBe(30_838_529)
    expect(snap.valor_venta_antes_iva).toBe(25_914_730)
  })
})
