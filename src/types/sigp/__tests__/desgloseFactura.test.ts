// Fase 1 del desglose IVA/AIU (02-dic-2026) — la preliquidación declara cómo
// FACTURA el contratista: sin_iva | iva_total | aiu. Derivados puros
// base_antes_iva (costo NEG → margen/utilidad) y total_con_iva (lo
// reconocido → anticipo, saldo, liquidación). Migración perezosa: modalidad
// ausente ⇒ sin_iva con el valor único de siempre, cero escrituras.
//
// ORÁCULO PRY-2026-059 (datos reales, ver ventaAntesIva.test.ts): venta antes
// de IVA $25.914.730, costo $20.011.370 → utilidad $5.903.360, margen 22,78 %.
// En sin_iva el resultado debe ser IDÉNTICO al de hoy.
import { describe, it, expect } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import {
  derivarFactura, facturaDe, modalidadFacturaDe, baseAntesIvaDe, totalConIvaDe,
  avisoIvaDe, construirFactura, cambioFactura, trazaFacturaDe, textoFactura,
  CAMPOS_FACTURA, MODALIDADES_FACTURA,
} from '../desgloseFactura'
import {
  utilidadDe, margenPctDe, anticipoValorDe, saldoValorDe, saldoRealDe, utilidadEsperadaDe, margenEsperadoPctDe,
} from '../proyecto'
import type { Proyecto } from '../proyecto'
import {
  patchDefinirPreliquidacion, patchCorregirPreliquidacion, patchLiquidarAsignacion, patchGirarAnticipo,
  patchAjustarAtomos, resolverFacturaCorreccion, acordadoDe, sintetizarAsignacionLegacy,
} from '../asignacion'
import type { AsignacionContratista } from '../asignacion'
import type { AlcanceGrupo } from '../proyecto'
import { indMargenReal, excluidoPorFaltaDeBase } from '../../../utils/sigp/indicadores'
import { fmtMoneyO } from '../../../utils/sigp/formato'

const ts = Timestamp.fromDate(new Date('2026-12-02T12:00:00Z'))

// ── Oráculo PRY-2026-059 (histórico SIN modalidad → interpretado sin_iva) ──
const PRE_059 = {
  valor_venta: 30_838_529,
  valor_venta_antes_iva: 25_914_730,
  valor_contratista: 20_011_370,
  anticipo_pct: 50,
}

// ── Caso AIU del despacho: CD 20M, A 1,6M, I 0,4M, U 1M, IVA 190k (19 % de U)
const AIU = { costo_directo: 20_000_000, administracion: 1_600_000, imprevistos: 400_000, utilidad_contratista: 1_000_000, iva: 190_000 }

describe('derivarFactura — LA función pura, tres modalidades', () => {
  it('sin_iva: base = valor_base, IVA 0, total = base', () => {
    expect(derivarFactura('sin_iva', { valor_base: 20_011_370 })).toEqual({
      base_antes_iva: 20_011_370, iva: 0, total_con_iva: 20_011_370, base_gravable: null,
    })
  })
  it('iva_total: base = subtotal, total = subtotal + IVA, gravable = subtotal', () => {
    expect(derivarFactura('iva_total', { subtotal: 10_000_000, iva: 1_900_000 })).toEqual({
      base_antes_iva: 10_000_000, iva: 1_900_000, total_con_iva: 11_900_000, base_gravable: 10_000_000,
    })
  })
  it('aiu: base = CD + A + I + U = 23M; IVA sobre U (base gravable 1M) = 190k; total 23,19M', () => {
    expect(derivarFactura('aiu', AIU)).toEqual({
      base_antes_iva: 23_000_000, iva: 190_000, total_con_iva: 23_190_000, base_gravable: 1_000_000,
    })
  })
  it('degradación: sin modalidad o con un componente faltante → todo null («—»), nunca 0', () => {
    expect(derivarFactura(undefined, AIU)).toEqual({ base_antes_iva: null, iva: null, total_con_iva: null, base_gravable: null })
    const { imprevistos: _i, ...sinI } = AIU
    expect(derivarFactura('aiu', sinI).total_con_iva).toBeNull()
    expect(derivarFactura('iva_total', { subtotal: 10 }).base_antes_iva).toBeNull()
    expect(derivarFactura('sin_iva', {}).base_antes_iva).toBeNull()
    expect(derivarFactura('sin_iva', { valor_base: NaN }).base_antes_iva).toBeNull()
    expect(derivarFactura('sin_iva', { valor_base: -1 }).base_antes_iva).toBeNull()
    expect(fmtMoneyO(derivarFactura(undefined, {}).total_con_iva)).toBe('—')
  })
  it('cada modalidad declara exactamente sus campos', () => {
    expect(MODALIDADES_FACTURA).toEqual(['sin_iva', 'iva_total', 'aiu'])
    expect(CAMPOS_FACTURA.sin_iva).toEqual(['valor_base'])
    expect(CAMPOS_FACTURA.iva_total).toEqual(['subtotal', 'iva'])
    expect(CAMPOS_FACTURA.aiu).toEqual(['costo_directo', 'administracion', 'imprevistos', 'utilidad_contratista', 'iva'])
  })
})

describe('migración perezosa — modalidad AUSENTE ⇒ sin_iva, cero escrituras', () => {
  it('el oráculo PRY-2026-059 sin modalidad se interpreta sin_iva con su valor único', () => {
    const congelado = JSON.stringify(PRE_059)
    expect(modalidadFacturaDe(PRE_059)).toBe('sin_iva')
    const f = facturaDe(PRE_059)
    expect(f.interpretada).toBe(true)
    expect(f.componentes).toEqual({ valor_base: 20_011_370 })
    expect(baseAntesIvaDe(PRE_059)).toBe(20_011_370)
    expect(totalConIvaDe(PRE_059)).toBe(20_011_370)
    // el registro NO se toca
    expect(JSON.stringify(PRE_059)).toBe(congelado)
    expect('modalidad_factura' in PRE_059).toBe(false)
  })
  it('ORÁCULO en sin_iva: utilidad $5.903.360 y margen 22,78 % — idénticos a hoy', () => {
    expect(utilidadDe(PRE_059)).toBe(5_903_360)
    expect(margenPctDe(PRE_059)).toBeCloseTo(22.78, 2)
    expect(utilidadEsperadaDe(PRE_059)).toBe(5_903_360)
    expect(margenEsperadoPctDe(PRE_059)).toBeCloseTo(22.78, 2)
    // declarado EXPLÍCITO sin_iva con el mismo valor: mismos números
    const explicito = { ...PRE_059, ...construirFactura('sin_iva', { valor_base: 20_011_370 })! }
    expect(utilidadDe(explicito)).toBe(5_903_360)
    expect(margenPctDe(explicito)).toBeCloseTo(22.78, 2)
    expect(anticipoValorDe(explicito)).toBe(anticipoValorDe(PRE_059))
  })
  it('anticipo/saldo del histórico = los de siempre (valor_contratista × %)', () => {
    expect(anticipoValorDe(PRE_059)).toBe(10_005_685)
    expect(saldoValorDe(PRE_059)).toBe(10_005_685)
  })
})

describe('margen sobre base_antes_iva, anticipo sobre total_con_iva', () => {
  const preAiu = { ...PRE_059, ...construirFactura('aiu', AIU)!, anticipo_pct: 50 }
  it('construirFactura fija valor_contratista = base antes de IVA (jamás divergen)', () => {
    expect(preAiu.valor_contratista).toBe(23_000_000)
    expect(preAiu.desglose_factura).toEqual({ ...AIU, base_antes_iva: 23_000_000, total_con_iva: 23_190_000 })
  })
  it('margen y utilidad usan la base ANTES de IVA (el IVA del contratista no es costo de NEG)', () => {
    // venta antes de IVA 25.914.730 − base 23.000.000
    expect(utilidadDe(preAiu)).toBe(2_914_730)
    expect(margenPctDe(preAiu)).toBeCloseTo((2_914_730 / 25_914_730) * 100, 10)
  })
  it('anticipo 50 % sobre el TOTAL CON IVA (23,19M → 11.595.000); saldo = total − anticipo', () => {
    expect(anticipoValorDe(preAiu)).toBe(11_595_000)
    expect(saldoValorDe(preAiu)).toBe(11_595_000)
    expect(saldoRealDe({ ...preAiu, anticipo: { fecha: ts, valor: 10_000_000, registrado_por: 'm' } })).toBe(13_190_000)
  })
  it('iva_total: anticipo 40 % de 11,9M', () => {
    const p = { anticipo_pct: 40, ...construirFactura('iva_total', { subtotal: 10_000_000, iva: 1_900_000 })! }
    expect(anticipoValorDe(p)).toBe(4_760_000)
  })
  it('degradación: modalidad declarada con desglose roto → anticipo/saldo null («—»), nunca 0', () => {
    const roto = { valor_contratista: 23_000_000, anticipo_pct: 50, modalidad_factura: 'aiu' as const, desglose_factura: { base_antes_iva: 23_000_000, total_con_iva: 23_190_000 } }
    expect(totalConIvaDe(roto)).toBeNull()
    expect(anticipoValorDe(roto)).toBeNull()
    expect(saldoValorDe(roto)).toBeNull()
    expect(saldoRealDe(roto)).toBeNull()
    expect(fmtMoneyO(anticipoValorDe(roto))).toBe('—')
  })
})

describe('aviso IVA ≠ 19 % — tolerancia $1, no bloquea', () => {
  it('AIU con IVA = 19 % de U → sin aviso', () => {
    expect(avisoIvaDe('aiu', AIU)).toBeNull()
  })
  it('a $1 de diferencia → sin aviso (redondeo); a $2 → aviso con las cifras', () => {
    expect(avisoIvaDe('aiu', { ...AIU, iva: 190_001 })).toBeNull()
    expect(avisoIvaDe('aiu', { ...AIU, iva: 189_999 })).toBeNull()
    const av = avisoIvaDe('aiu', { ...AIU, iva: 190_002 })!
    expect(av).toEqual({ base_gravable: 1_000_000, iva: 190_002, esperado: 190_000, diferencia: 2 })
  })
  it('iva_total con IVA sobre el total en vez del subtotal → aviso', () => {
    expect(avisoIvaDe('iva_total', { subtotal: 10_000_000, iva: 1_900_000 })).toBeNull()
    expect(avisoIvaDe('iva_total', { subtotal: 10_000_000, iva: 1_600_000 })!.diferencia).toBe(-300_000)
  })
  it('subtotal con decimales: 19 % de 1.234.567 = 234.567,73 → IVA 234.568 dentro de la tolerancia', () => {
    expect(avisoIvaDe('iva_total', { subtotal: 1_234_567, iva: 234_568 })).toBeNull()
  })
  it('sin_iva o sin datos → nunca avisa', () => {
    expect(avisoIvaDe('sin_iva', { valor_base: 5 })).toBeNull()
    expect(avisoIvaDe(undefined, AIU)).toBeNull()
    expect(avisoIvaDe('aiu', { costo_directo: 1 })).toBeNull()
  })
  it('el aviso NO bloquea: construirFactura acepta el IVA distinto', () => {
    expect(construirFactura('aiu', { ...AIU, iva: 500_000 })!.desglose_factura.total_con_iva).toBe(23_500_000)
  })
})

describe('construirFactura — modalidad OBLIGATORIA, sin default', () => {
  it('sin modalidad → null (la UI no guarda)', () => {
    expect(construirFactura(undefined, { valor_base: 1 })).toBeNull()
  })
  it('componente faltante o base no positiva → null', () => {
    expect(construirFactura('iva_total', { subtotal: 1 })).toBeNull()
    expect(construirFactura('sin_iva', { valor_base: 0 })).toBeNull()
  })
  it('descarta campos de otra modalidad (no se persiste basura)', () => {
    const f = construirFactura('sin_iva', { valor_base: 5, iva: 9, subtotal: 3 })!
    expect(f.desglose_factura).toEqual({ valor_base: 5, base_antes_iva: 5, total_con_iva: 5 })
  })
})

describe('traza del cambio de desglose', () => {
  it('cambioFactura: histórico ↔ sin_iva explícito con el mismo valor NO es cambio; a AIU sí', () => {
    const explicito = { ...construirFactura('sin_iva', { valor_base: 20_011_370 })! }
    expect(cambioFactura(PRE_059, explicito)).toBe(false)
    expect(cambioFactura(PRE_059, { ...construirFactura('aiu', AIU)! })).toBe(true)
  })
  it('trazaFacturaDe marca el "antes" histórico como interpretado; textoFactura lo dice', () => {
    const t = trazaFacturaDe(PRE_059)
    expect(t).toEqual({
      modalidad_factura: 'sin_iva',
      desglose_factura: { valor_base: 20_011_370, base_antes_iva: 20_011_370, total_con_iva: 20_011_370 },
      interpretada: true,
    })
    expect(textoFactura(t)).toContain('interpretada')
    expect(textoFactura(trazaFacturaDe(construirFactura('aiu', AIU)!)))
      .toBe('AIU — CD 20000000 + A 1600000 + I 400000 + U 1000000 = base 23000000 + IVA 190000 = 23190000')
  })
})

// ── Camino POR ASIGNACIÓN (el vigente en prod) ──
const ALCANCE: AlcanceGrupo[] = [{ grupo: 'Ensayos', items: 2, subtotal: 30_000_000 }]
const asig = (over: Partial<AsignacionContratista> = {}): AsignacionContratista => ({
  id: 'a1', contratista_id: 'c1', contratista_nombre: 'C',
  habilitacion_snapshot: { estado: 'activo', fuente: 'x', fecha_consulta: ts },
  atomos: ['Ensayos'], modalidad: 'todo_costo',
  estado: 'asignada', compras_reembolsos: [], asignado_por: 'u', fecha: ts,
  historial: [], fecha_creacion: ts, ...over,
})

describe('patchDefinirPreliquidacion — modalidad obligatoria y desglose congelado', () => {
  it('sin modalidad → null (no hay default)', () => {
    expect(patchDefinirPreliquidacion(asig(), { modalidad_factura: undefined, componentes: { valor_base: 1_000 }, anticipo_pct: 50 }, ALCANCE, 'u', ts)).toBeNull()
  })
  it('AIU nueva: valor_contratista = base 23M, desglose + derivados congelados, traza estructurada', () => {
    const r = patchDefinirPreliquidacion(asig(), { modalidad_factura: 'aiu', componentes: AIU, anticipo_pct: 50 }, ALCANCE, 'u', ts)!
    const pre = r.sub.preliquidacion!
    expect(pre.valor_contratista).toBe(23_000_000)
    expect(pre.modalidad_factura).toBe('aiu')
    expect(pre.desglose_factura).toEqual({ ...AIU, base_antes_iva: 23_000_000, total_con_iva: 23_190_000 })
    expect(r.margen.costo).toBe(23_000_000)                 // margen contra la base antes de IVA
    expect(r.entradaHistorial.desglose_despues?.modalidad_factura).toBe('aiu')
    expect(r.entradaHistorial.motivo).toContain('factura AIU')
    expect(r.entradaHistorial.motivo).not.toContain('≠ 19 %')
  })
  it('IVA ≠ 19 %: se define igual y queda la constancia en el historial', () => {
    const r = patchDefinirPreliquidacion(asig(), { modalidad_factura: 'aiu', componentes: { ...AIU, iva: 250_000 }, anticipo_pct: 50 }, ALCANCE, 'u', ts)!
    expect(r.entradaHistorial.motivo).toContain('≠ 19 %')
  })
})

describe('patchCorregirPreliquidacion — corrección sin_iva → aiu con antes/después', () => {
  const vieja = asig({
    estado: 'anticipo_girado',
    preliquidacion: { valor_alcance: 30_000_000, valor_contratista: 20_000_000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts, aprobada_por: 'm', fecha_aprobacion: ts, giros: [{ fecha: ts, valor: 10_000_000, registrado_por: 'm' }] },
  })
  it('AJUSTE en ejecución: desglose_antes (interpretado sin_iva) y desglose_despues (AIU) estructurados', () => {
    const r = patchCorregirPreliquidacion(vieja, true, { anticipo_pct: 50, modalidad_factura: 'aiu', componentes: AIU }, 'el contratista factura con AIU', 'u', ts)!
    expect(r.ajuste).toBe(true)
    const pre = r.sub.preliquidacion!
    expect(pre.modalidad_factura).toBe('aiu')
    expect(pre.valor_contratista).toBe(23_000_000)
    expect(pre.giros).toEqual(vieja.preliquidacion!.giros)        // el giro no se toca
    expect(r.entradaHistorial.desglose_antes).toEqual({
      modalidad_factura: 'sin_iva', interpretada: true,
      desglose_factura: { valor_base: 20_000_000, base_antes_iva: 20_000_000, total_con_iva: 20_000_000 },
    })
    expect(r.entradaHistorial.desglose_despues).toEqual({
      modalidad_factura: 'aiu', desglose_factura: { ...AIU, base_antes_iva: 23_000_000, total_con_iva: 23_190_000 },
    })
    expect(r.entradaHistorial.motivo).toContain('factura: sin IVA (interpretada')
    expect(r.entradaHistorial.motivo).toContain('→ AIU')
  })
  it('solo cambiar la modalidad (misma base) también es un cambio trazable', () => {
    const r = patchCorregirPreliquidacion(vieja, true, { anticipo_pct: 50, modalidad_factura: 'iva_total', componentes: { subtotal: 20_000_000, iva: 3_800_000 } }, 'factura con IVA', 'u', ts)!
    expect(r.sub.preliquidacion!.valor_contratista).toBe(20_000_000)
    expect(r.entradaHistorial.desglose_despues!.modalidad_factura).toBe('iva_total')
  })
  it('re-declarar sin_iva con el mismo valor y mismo % → sin cambios (null)', () => {
    expect(patchCorregirPreliquidacion(vieja, true, { anticipo_pct: 50, modalidad_factura: 'sin_iva', componentes: { valor_base: 20_000_000 } }, 'x', 'u', ts)).toBeNull()
  })
  it('modalidad elegida con desglose incompleto → null', () => {
    expect(patchCorregirPreliquidacion(vieja, true, { anticipo_pct: 50, modalidad_factura: 'aiu', componentes: { costo_directo: 1 } }, 'x', 'u', ts)).toBeNull()
  })
  it('camino previo (valor único) sobre una preliquidación AIU → null: la base no diverge de su desglose', () => {
    const aiu = { ...vieja, preliquidacion: { ...vieja.preliquidacion!, ...construirFactura('aiu', AIU)! } }
    expect(patchCorregirPreliquidacion(aiu, true, { valor_contratista: 21_000_000, anticipo_pct: 50 }, 'x', 'u', ts)).toBeNull()
    expect(resolverFacturaCorreccion(aiu.preliquidacion, { valor_contratista: 23_000_000 })).toEqual({ valor: 23_000_000 })
  })
})

describe('consumidores — giros, liquidación, ajuste de átomos, síntesis legacy', () => {
  const aiuGirada = asig({
    estado: 'anticipo_girado',
    preliquidacion: {
      valor_alcance: 30_000_000, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts, aprobada_por: 'm', fecha_aprobacion: ts,
      ...construirFactura('aiu', AIU)!,
      giros: [{ fecha: ts, valor: 11_595_000, registrado_por: 'm' }],
    },
  })
  it('acordado (umbral del sobre-giro) = total con IVA', () => {
    expect(acordadoDe(aiuGirada.preliquidacion!)).toBe(23_190_000)
    const aprobada = { ...aiuGirada, estado: 'preliquidacion_aprobada' as const, preliquidacion: { ...aiuGirada.preliquidacion!, giros: [] } }
    // girar 23,1M NO supera lo acordado (23,19M) aunque supere la base (23M)
    expect(patchGirarAnticipo(aprobada, { fecha: ts, valor: 23_100_000, registrado_por: 'm' }, 'm', ts)!.sobreAcordado).toBe(false)
  })
  it('liquidación: lo reconocido = total con IVA; saldo = total − anticipo', () => {
    const r = patchLiquidarAsignacion(aiuGirada, 'pagado_cliente', { retenciones: [] }, true, 'm', ts)!
    expect(r.liquidacion.mano_obra).toBe(23_190_000)
    expect(r.liquidacion.total_final).toBe(23_190_000)
    expect(r.liquidacion.saldo_final).toBe(11_595_000)
  })
  it('liquidación de un histórico (sin modalidad): idéntica a la de siempre', () => {
    const hist = asig({
      estado: 'anticipo_girado',
      preliquidacion: { valor_alcance: 30_000_000, valor_contratista: 20_011_370, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts, giros: [{ fecha: ts, valor: 10_000_000, registrado_por: 'm' }] },
    })
    const r = patchLiquidarAsignacion(hist, 'pagado_cliente', { retenciones: [] }, true, 'm', ts)!
    expect(r.liquidacion.mano_obra).toBe(20_011_370)
    expect(r.liquidacion.saldo_final).toBe(10_011_370)
  })
  it('liquidación con desglose roto → null (jamás un número inventado en un documento de pago)', () => {
    const roto = { ...aiuGirada, preliquidacion: { ...aiuGirada.preliquidacion!, desglose_factura: { base_antes_iva: 1, total_con_iva: 1 } } }
    expect(patchLiquidarAsignacion(roto, 'pagado_cliente', { retenciones: [] }, true, 'm', ts)).toBeNull()
  })
  it('ajustar átomos con AIU: confirmar igual pasa; cambiar el valor exige corregir (null)', () => {
    const alc: AlcanceGrupo[] = [...ALCANCE, { grupo: 'Otro', items: 1, subtotal: 5_000_000 }]
    const cambia = patchAjustarAtomos(aiuGirada, ['Ensayos', 'Otro'], alc, [aiuGirada], 'agrega Otro', 'u', ts, 24_000_000, true)
    expect(cambia).toBeNull()
    const igual = patchAjustarAtomos(aiuGirada, ['Ensayos', 'Otro'], alc, [aiuGirada], 'agrega Otro', 'u', ts, 23_000_000, true)!
    expect(igual.sub.preliquidacion!.desglose_factura!.total_con_iva).toBe(23_190_000)
  })
  it('síntesis legacy arrastra el desglose del padre tal cual', () => {
    const p = {
      asignacion: { contratista_id: 'c', contratista_nombre: 'C', habilitacion_snapshot: { estado: 'activo', fuente: 'x', fecha_consulta: ts }, asignado_por: 'u', fecha: ts },
      preliquidacion: { valor_venta: 1, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts, ...construirFactura('aiu', AIU)! },
      snapshot: { cliente: 'C', asunto: 'A', valor_venta: 1, esquema_tributario: 'iva_pleno', alcance: [], total_items: 0 },
      fecha_creacion: ts,
    } as unknown as Pick<Proyecto, 'asignacion' | 'preliquidacion' | 'liquidacion' | 'compras_reembolsos' | 'snapshot' | 'fecha_creacion'>
    const s = sintetizarAsignacionLegacy(p)!
    expect(s.preliquidacion!.modalidad_factura).toBe('aiu')
    expect(s.preliquidacion!.desglose_factura!.total_con_iva).toBe(23_190_000)
  })
})

describe('Punto C — «N proyectos excluidos por falta de base»', () => {
  const proyecto = (over: Partial<Proyecto>): Proyecto => ({
    id: 'x', consecutivo: 'PRY-2026-001', origen: 'cotizacion',
    snapshot: { cliente: 'C', asunto: 'A', valor_venta: 1000, esquema_tributario: 'iva_pleno', alcance: [], total_items: 0 },
    estado: 'ejecutado', historial: [], creado_por: 'u', fecha_creacion: ts,
    ...over,
  } as Proyecto)
  const preCon = (antesIva?: number) => ({
    valor_venta: 1190, ...(antesIva !== undefined ? { valor_venta_antes_iva: antesIva } : {}),
    valor_contratista: 700, anticipo_pct: 50, definida_por: 'u', fecha_definicion: ts, costo_ejecutado: 700,
  })
  it('un ejecutado sin venta antes de IVA legible se CUENTA como excluido; el agregado no lo incluye', () => {
    const ps = [
      proyecto({ id: 'a', preliquidacion: preCon(1000) }),
      proyecto({ id: 'b', preliquidacion: preCon(undefined) }),   // histórico sin base, sin versión derivada
    ]
    expect(excluidoPorFaltaDeBase(ps[1], 0)).toBe(true)
    const r = indMargenReal(ps, {}, null)
    expect(r.proyectos).toBe(1)
    expect(r.excluidos_sin_base).toBe(1)
    expect(r.valor).toBeCloseTo(30, 10)
  })
  it('excluido por OTRO motivo (no ejecutado) no cuenta como "falta de base"', () => {
    const p = proyecto({ id: 'c', estado: 'en_ejecucion', preliquidacion: preCon(undefined) })
    expect(excluidoPorFaltaDeBase(p, 0)).toBe(false)
    expect(indMargenReal([p], {}, null).excluidos_sin_base).toBe(0)
  })
  it('sin excluidos → 0 (la tarjeta no muestra el aviso)', () => {
    expect(indMargenReal([proyecto({ id: 'a', preliquidacion: preCon(1000) })], {}, null).excluidos_sin_base).toBe(0)
  })
  it('todos excluidos → valor null pero el conteo se conserva', () => {
    const r = indMargenReal([proyecto({ id: 'b', preliquidacion: preCon(undefined) })], {}, null)
    expect(r.valor).toBeNull()
    expect(r.excluidos_sin_base).toBe(1)
  })
})
