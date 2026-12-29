import { describe, expect, it } from 'vitest'
import { fraseDeCorte, huecosDelLote } from '../avisosDelTurno'

const hueco = {
  codigo: 'hueco', hueco: true, palabra: 'mantenimiento', motivo: 'tope',
  desde_iso: '2026-12-27T00:00:00-05:00', fecha_mas_antigua_iso: '2026-12-28T15:21:00-05:00',
}

describe('avisos del turno', () => {
  it('el hueco dice la palabra, el tramo y quién lo trae', () => {
    expect(huecosDelLote({ avisos: [{ codigo: 'captcha' }, hueco] })).toEqual([
      'mantenimiento: faltó ver del 27 de diciembre, 12:00 a. m. al 28 de diciembre, 3:21 p. m. '
      + 'El radar los trae en unos días.',
    ])
  })
  it('cortado por falta de respuesta, se vuelve a leer', () => {
    const [linea] = huecosDelLote({ avisos: [{ ...hueco, motivo: 'sin_respuesta' }] })
    expect(linea).toContain('El próximo turno vuelve a leer ese tramo.')
  })
  it('aguanta un lote roto', () => {
    expect(huecosDelLote({})).toEqual([])
    expect(huecosDelLote({ avisos: [null, 3, { codigo: 'hueco' }] })).toEqual([])
    expect(huecosDelLote({ avisos: [{ codigo: 'hueco', palabra: 'a', desde_iso: 7 }] }))
      .toEqual(['a: faltó ver una parte. El radar los trae en unos días.'])
  })
  it.each(['captcha', 'estructura_cambiada', 'sin_respuesta', 'error_pagina', 'otro'])(
    'una sola frase para %s', falla => {
      const f = fraseDeCorte(falla)
      expect(f.endsWith('.')).toBe(true)
      expect(f.slice(0, -1)).not.toContain('. ')
    })
})
