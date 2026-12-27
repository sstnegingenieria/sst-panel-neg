import { describe, it, expect } from 'vitest'
import { sinRecibirOfertas, pideVerificarSiContinua } from '../faseSecop'

const OBS = 'Presentación de observaciones'
const base = {
  radar: { fase: OBS }, estado_fuente: 'publicado', publicado: true,
  cierre_iso: '2027-01-12' as string | null,
}

describe('sinRecibirOfertas', () => {
  it('proyecto de pliego: manda la fase actual sobre la de nacimiento', () => {
    expect(sinRecibirOfertas({ ...base, fase_actual: OBS }, '2027-02-01')).toBe('pliego')
    expect(sinRecibirOfertas({ ...base, fase_actual: 'Presentación de oferta' }, '2027-01-01'))
      .toBeNull()
    expect(sinRecibirOfertas({ ...base, fase_actual: 'Presentación de Observaciones' }, '2027-02-01'))
      .toBe('pliego')
  })

  it('sin fase actual solo se cree en la de nacimiento mientras la fecha no pasó', () => {
    expect(sinRecibirOfertas(base, '2027-01-12')).toBe('pliego')
    expect(sinRecibirOfertas(base, '2027-01-13')).toBeNull()
  })

  it('borrador: sin publicar y la entidad dice borrador o en aprobación', () => {
    const borrador = {
      ...base, radar: { fase: 'Presentación de oferta' }, publicado: false,
      estado_fuente: 'borrador',
    }
    expect(sinRecibirOfertas(borrador, '2027-02-01')).toBe('borrador')
    expect(sinRecibirOfertas({ ...borrador, estado_fuente: 'en_aprobacion' }, '2027-02-01'))
      .toBe('borrador')
    expect(sinRecibirOfertas({ ...borrador, publicado: true }, '2027-02-01')).toBeNull()
  })

  it('lo cancelado no se protege, y lo que no vino del radar tampoco', () => {
    expect(sinRecibirOfertas(
      { ...base, fase_actual: OBS, estado_fuente: 'cancelado' }, '2027-01-01')).toBeNull()
    expect(sinRecibirOfertas({ ...base, radar: null }, '2027-01-01')).toBeNull()
  })
})

describe('pideVerificarSiContinua', () => {
  it('se enciende al cumplirse 15 días hábiles desde la fecha provisional', () => {
    // 30-nov-2026 + 15 hábiles = 22-dic (el 8-dic es festivo).
    expect(pideVerificarSiContinua('2026-11-30', '2026-12-21')).toBe(false)
    expect(pideVerificarSiContinua('2026-11-30', '2026-12-22')).toBe(true)
  })

  it('nunca antes de la fecha ni sin fecha', () => {
    expect(pideVerificarSiContinua('2027-01-30', '2027-01-01')).toBe(false)
    expect(pideVerificarSiContinua(null, '2027-01-01')).toBe(false)
  })
})
