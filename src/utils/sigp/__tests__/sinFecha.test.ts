// La regla de «Sin fecha: ¿sigue abierto?»: nada se esconde solo.

import { describe, it, expect } from 'vitest'
import { DIAS_SIN_FECHA, motivoSigueAbierto } from '../bandejaLicitaciones'
import { patchDejarSinFecha } from '../../../types/sigp/licitacion'

const ts = (iso: string) => ({ toDate: () => new Date(`${iso}T12:00:00-05:00`) })

const base = (extra: Record<string, unknown> = {}) => ({
  estado: 'detectada',
  modalidad: 'regimen_especial',
  cronograma: { cierre: null, manifestacion: null },
  creado_en: ts('2026-12-01'),
  ...extra,
}) as unknown as Parameters<typeof motivoSigueAbierto>[0]

describe('motivoSigueAbierto', () => {
  it('no pregunta antes de los 10 días hábiles', () => {
    expect(motivoSigueAbierto(base(), '2026-12-10')).toBeNull()
  })

  it('pregunta al cumplirlos', () => {
    // 1-dic a 16-dic: 10 hábiles (el 8 es festivo).
    expect(motivoSigueAbierto(base(), '2026-12-16'))
      .toBe(`Lleva ${DIAS_SIN_FECHA} días hábiles sin fecha de cierre`)
  })

  it('pregunta de inmediato si SECOP ya lo muestra en evaluación o adjudicado', () => {
    expect(motivoSigueAbierto(base({ estado_fuente: 'evaluacion' }), '2026-12-02'))
      .toBe('SECOP ya lo muestra en evaluación')
    expect(motivoSigueAbierto(base({ estado_fuente: 'seleccionado' }), '2026-12-02'))
      .toBe('SECOP ya lo muestra adjudicado')
  })

  it('con fecha de cierre no pregunta', () => {
    const l = base({ cronograma: { cierre: ts('2027-01-20'), manifestacion: null } })
    expect(motivoSigueAbierto(l, '2026-12-30')).toBeNull()
  })

  it('«dejar 10 días más» cuenta desde ahí, aunque SECOP diga evaluación', () => {
    const l = base({
      estado_fuente: 'evaluacion',
      sin_fecha_revisado: { por: 'u1', el: ts('2026-12-16') },
    })
    expect(motivoSigueAbierto(l, '2026-12-17')).toBeNull()
    expect(motivoSigueAbierto(l, '2027-01-04')).toContain('sin fecha de cierre')
  })
})

describe('patchDejarSinFecha', () => {
  const doc = (estado: string) => ({ estado, origen: 'secop_ii' }) as never

  it('deja quién y cuándo', () => {
    const p = patchDejarSinFecha(doc('detectada'), { uid: 'u1' }, 'ahora')
    expect(p?.sin_fecha_revisado).toEqual({ por: 'u1', el: 'ahora' })
    expect(p).toMatchObject({ actualizado_por: 'u1' })
  })

  it('sobre un proceso cerrado no escribe', () => {
    expect(patchDejarSinFecha(doc('descartada'), { uid: 'u1' }, 'ahora')).toBeNull()
  })
})
