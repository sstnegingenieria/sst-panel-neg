import { describe, it, expect } from 'vitest'
import { procesosParecidos, MAX_PARECIDOS } from '../procesosParecidos'
import type { ProcesoComparable } from '../procesosParecidos'

const p = (id: string, extra: Partial<ProcesoComparable> = {}): ProcesoComparable => ({
  id,
  numero_proceso: `N-${id}`,
  estado: 'perdida',
  objeto: 'MANTENIMIENTO DE REDES ELÉCTRICAS Y LUMINARIAS',
  entidad: { nombre: 'ALCALDIA DE PRUEBA' },
  presupuesto_oficial: 100_000_000,
  oferta_neg: 90_000_000,
  oferta_ganador: 80_000_000,
  motivo_descarte: null,
  ...extra,
})

const este = p('este', {
  estado: 'detectada', oferta_neg: null, oferta_ganador: null,
  objeto: 'Mantenimiento de la red eléctrica y luminarias del palacio municipal',
})

describe('procesos parecidos · cuáles', () => {
  it('encuentra el del mismo objeto aunque sea de otra entidad, con plural y tildes', () => {
    const r = procesosParecidos(este, [p('a', { entidad: { nombre: 'OTRA' } })])
    expect(r.map(x => x.id)).toEqual(['a'])
    expect(r[0].misma_entidad).toBe(false)
  })

  it('las palabras de oficio solas no hacen parecido', () => {
    const r = procesosParecidos(este, [p('a', {
      objeto: 'MANTENIMIENTO PREVENTIVO Y CORRECTIVO DE VEHICULOS', entidad: { nombre: 'OTRA' },
    })])
    expect(r).toEqual([])
  })

  it('la muletilla de pliego no hace parecido', () => {
    const muletilla = 'CONTRATAR POR EL SISTEMA DE PRECIOS UNITARIOS FIJOS SIN FÓRMULA DE REAJUSTE '
      + 'EL MANTENIMIENTO DE LA INFRAESTRUCTURA FÍSICA DE LAS SEDES '
    const r = procesosParecidos(
      { ...este, objeto: muletilla + 'CUBIERTAS' },
      [p('a', { objeto: muletilla + 'ASCENSORES', entidad: { nombre: 'OTRA' } })],
    )
    expect(r).toEqual([])
  })

  it('el nombre de la entidad dentro del objeto no cuenta como trabajo parecido', () => {
    const r = procesosParecidos(
      { id: 'este', objeto: 'Pintura Registraduría Nacional', entidad: { nombre: 'REGISTRADURIA DEL ESTADO CIVIL' } },
      [p('a', { objeto: 'Ascensores Registraduría Civil', entidad: { nombre: 'REGISTRADURIA DEL ESTADO CIVIL' } })],
    )
    expect(r).toEqual([])
  })

  it('no se compara consigo mismo ni con lo que no tiene resultado', () => {
    const r = procesosParecidos(este, [
      p('este'),
      p('b', { estado: 'detectada' }),
      p('c', { estado: 'descartada', motivo_descarte: 'SORTEO' }),
      p('d', { de_prueba: true }),
    ])
    expect(r).toEqual([])
  })

  it('un descarte por falta de experiencia sí enseña algo', () => {
    const r = procesosParecidos(este, [
      p('a', { estado: 'descartada', motivo_descarte: 'EXPERIENCIA', oferta_neg: null, oferta_ganador: null }),
    ])
    expect(r[0].resultado).toBe('No se presentó')
    expect(r[0].porque).toBe('Experiencia no acreditable')
  })

  it('la misma entidad va primero y son pocos', () => {
    const otros = Array.from({ length: 8 }, (_, i) => p(`x${i}`, { entidad: { nombre: 'OTRA' } }))
    const r = procesosParecidos(este, [...otros, p('mia')])
    expect(r).toHaveLength(MAX_PARECIDOS)
    expect(r[0].id).toBe('mia')
    expect(r[0].misma_entidad).toBe(true)
  })
})

describe('procesos parecidos · porcentajes y razón', () => {
  const uno = (extra: Partial<ProcesoComparable>) => procesosParecidos(este, [p('a', extra)])[0]

  it('el porcentaje es oferta sobre presupuesto', () => {
    const r = uno({})
    expect(r.pct_neg).toBe(90)
    expect(r.pct_ganador).toBe(80)
  })

  it('sin oferta o sin presupuesto no se calcula nada', () => {
    expect(uno({ oferta_ganador: null }).pct_ganador).toBeNull()
    expect(uno({ presupuesto_oficial: 0 }).pct_neg).toBeNull()
  })

  it('un 0,89 en un campo de plata no es una oferta', () => {
    expect(uno({ oferta_ganador: 0.89 }).pct_ganador).toBeNull()
  })

  it('lee el porqué de la nota, no del rótulo de la columna mipyme', () => {
    expect(uno({
      observacion_cruda: 'LIMITACIÓN MIPYMES (col. mal rotulada, contiene fechas): — | OBSERVACIÓN: MENOR PRECIO',
    }).porque).toBe('Ganó el menor precio')
    expect(uno({ observacion_cruda: 'LIMITACIÓN MIPYMES (col. mal rotulada, contiene fechas): 45854.5' }).porque)
      .toBeNull()
  })

  it('no repite texto libre que no reconoce', () => {
    expect(uno({ observacion_cruda: 'OBSERVACIÓN: se la llevó la empresa tal' }).porque).toBeNull()
  })

  it('el ganado por NEG se dice', () => {
    expect(uno({ estado: 'adjudicada' }).resultado).toBe('Lo ganó NEG')
  })
})
