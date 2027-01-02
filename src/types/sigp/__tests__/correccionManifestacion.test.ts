import { describe, it, expect } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import { patchCorregirManifestacion } from '../licitacion'

const ts = (dia: string) => Timestamp.fromDate(new Date(`${dia}T12:00:00`))
const AHORA = ts('2027-01-04')
const gerencia = { uid: 'g1', rol: 'gerencia_general', nombre: 'Gerencia' }
const l = {
  cronograma: {
    publicacion: ts('2026-12-28'), manifestacion: ts('2026-01-07'),
    sorteo: null, cierre: ts('2027-01-20'), adjudicacion: null,
  },
  manifestacion_registro: { por: 'k1', en: ts('2026-12-29'), fuente: 'portal' as const },
}

describe('corregir la fecha de manifestación', () => {
  it('cambia la fecha y guarda quién, cuándo y el valor anterior', () => {
    const p = patchCorregirManifestacion(l, gerencia, AHORA, ts('2027-01-07'))
    expect(p?.cronograma.manifestacion?.toMillis()).toBe(ts('2027-01-07').toMillis())
    expect(p?.manifestacion_registro).toMatchObject({ por: 'g1', fuente: 'portal' })
    expect(p?.correcciones_manifestacion).toEqual([{
      anterior: ts('2026-01-07'), registrada_por: 'k1',
      por: 'g1', por_nombre: 'Gerencia', en: AHORA,
    }])
    expect(p?.actualizado_por).toBe('g1')
  })

  it('una segunda corrección no pisa la primera', () => {
    const uno = patchCorregirManifestacion(l, gerencia, AHORA, ts('2027-01-07'))!
    const dos = patchCorregirManifestacion(
      { ...l, ...uno }, gerencia, AHORA, ts('2027-01-08'))
    expect(dos?.correcciones_manifestacion.map(c => c.registrada_por)).toEqual(['k1', 'g1'])
  })

  it('se puede quitar, y queda el valor que tenía', () => {
    const p = patchCorregirManifestacion(l, gerencia, AHORA, null)
    expect(p?.cronograma.manifestacion).toBeNull()
    expect(p?.manifestacion_registro).toBeNull()
    expect(p?.correcciones_manifestacion).toHaveLength(1)
  })

  it('solo gerencia, solo sobre una fecha que existe y solo si cambia', () => {
    expect(patchCorregirManifestacion(
      l, { ...gerencia, rol: 'operacion_comercial' }, AHORA, ts('2027-01-07'))).toBeNull()
    expect(patchCorregirManifestacion(
      { ...l, cronograma: { ...l.cronograma, manifestacion: null } },
      gerencia, AHORA, ts('2027-01-07'))).toBeNull()
    expect(patchCorregirManifestacion(l, gerencia, AHORA, ts('2026-01-07'))).toBeNull()
  })
})
