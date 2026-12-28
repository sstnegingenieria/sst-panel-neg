/**
 * REPUBLICADOS — un proceso que la entidad vuelve a publicar no nace dos veces.
 *
 * Los casos salen de los 8 pares reales medidos en el Radar vivo el
 * 27-dic-2026: misma entidad, mismo número, mismo objeto, y en 7 de ellos uno
 * descartado y el otro detectado.
 */
import { describe, it, expect } from 'vitest'
import {
  claveEntidadReferencia, indiceRepublicacion, resolverRepublicacion,
  diaEnPalabras, type DocParaRepublicacion,
} from '../republicados'

const OBJ = 'PRESTACION DE SERVICIOS DE MANTENIMIENTO DE LA SEDE'

function doc(extra: Partial<DocParaRepublicacion> = {}): DocParaRepublicacion {
  return {
    id: 'viejo',
    entidad: 'ALCALDIA MUNICIPAL DE CHIA',
    numero_proceso: 'SAMC-025-2026',
    objeto: OBJ,
    estado: 'detectada',
    ...extra,
  }
}

const nueva = (extra: Partial<DocParaRepublicacion> = {}) => ({
  entidad: 'ALCALDIA MUNICIPAL DE CHIA',
  numero_proceso: 'SAMC-025-2026',
  objeto: OBJ,
  ...extra,
})

describe('republicados · la clave del cruce', () => {
  it('ignora tildes, mayúsculas y puntuación', () => {
    expect(claveEntidadReferencia('Alcaldía de Chía', 'MC-100-2026'))
      .toBe(claveEntidadReferencia('ALCALDIA DE CHIA', 'mc 100 2026'))
  })

  it('un punto o un espacio al final del número NO es otro proceso', () => {
    // El par real del Radar vivo: `C_O.IP_001_2026` y `C_O.IP_001_2026.`.
    const e = 'EMPRESA MUNICIPAL DE MAQUINARIA, TRANSPORTE Y SERVICIOS'
    const base = claveEntidadReferencia(e, 'C_O.IP_001_2026')
    for (const n of ['C_O.IP_001_2026.', 'C_O.IP_001_2026 ', ' C_O.IP_001_2026']) {
      expect(claveEntidadReferencia(e, n), n).toBe(base)
    }
  })
})

describe('republicados · la decisión', () => {
  it('sin nada parecido, nace como siempre', () => {
    const i = indiceRepublicacion([doc({ numero_proceso: 'OTRO-1-2026' })])
    expect(resolverRepublicacion(i, nueva()).decision).toBe('crea')
  })

  it('el anterior SIGUE VIVO: no nace otro, se actualiza ese', () => {
    const i = indiceRepublicacion([doc({ estado: 'detectada' })])
    const r = resolverRepublicacion(i, nueva())
    expect(r.decision).toBe('actualiza')
    if (r.decision !== 'actualiza') return
    expect(r.doc_id).toBe('viejo')
  })

  it('«vivo» incluye todo lo que sigue en juego, no solo `detectada`', () => {
    for (const estado of ['en_evaluacion', 'en_preparacion', 'manifestada', 'presentada'] as const) {
      const i = indiceRepublicacion([doc({ estado })])
      expect(resolverRepublicacion(i, nueva()).decision, estado).toBe('actualiza')
    }
  })

  it('el anterior está DESCARTADO: nace el nuevo, con el aviso enlazado', () => {
    const i = indiceRepublicacion([doc({
      estado: 'descartada',
      motivo_descarte: 'SORTEO',
      salio_el: '2026-12-12T10:00:00.000Z',
    })])
    const r = resolverRepublicacion(i, nueva())
    expect(r.decision).toBe('republicado')
    if (r.decision !== 'republicado') return
    expect(r.doc_id).toBe('viejo')
    expect(r.aviso).toBe('Republicado. El anterior se descartó el 12 de '
      + 'diciembre de 2026 por sorteo de consolidación')
  })

  it('el anterior se CERRÓ por otra vía: lo dice con sus palabras', () => {
    const i = indiceRepublicacion([doc({
      estado: 'desierta', salio_el: '2026-11-03T10:00:00.000Z',
    })])
    const r = resolverRepublicacion(i, nueva())
    expect(r.decision).toBe('republicado')
    if (r.decision !== 'republicado') return
    expect(r.aviso).toContain('quedó en desierta el 3 de noviembre de 2026')
  })

  it('sin fecha ni motivo el aviso se arma igual, sin inventar nada', () => {
    const i = indiceRepublicacion([doc({ estado: 'descartada' })])
    const r = resolverRepublicacion(i, nueva())
    if (r.decision !== 'republicado') throw new Error(r.decision)
    expect(r.aviso).toBe('Republicado. El anterior se descartó')
  })

  it('mismo número y OBJETO DISTINTO: nace marcado, no se fusiona', () => {
    const i = indiceRepublicacion([doc({ objeto: 'SUMINISTRO DE PAPELERIA' })])
    const r = resolverRepublicacion(i, nueva())
    expect(r.decision).toBe('posible_duplicado')
    if (r.decision !== 'posible_duplicado') return
    expect(r.aviso).toBe('Posible duplicado de SAMC-025-2026')
  })

  it('un objeto vacío de un lado no se declara igual al otro', () => {
    const i = indiceRepublicacion([doc({ objeto: null })])
    expect(resolverRepublicacion(i, nueva()).decision).toBe('posible_duplicado')
  })

  it('dos candidatos y uno vivo: manda el vivo, no nace nada', () => {
    const i = indiceRepublicacion([
      doc({ id: 'descartado', estado: 'descartada' }),
      doc({ id: 'vivo', estado: 'detectada' }),
    ])
    const r = resolverRepublicacion(i, nueva())
    expect(r.decision).toBe('actualiza')
    if (r.decision !== 'actualiza') return
    expect(r.doc_id).toBe('vivo')
    expect(r.candidatos).toEqual(['descartado', 'vivo'])
  })

  it('CLAVE: dos VIVOS que dicen lo mismo → se refresca uno y el otro queda señalado', () => {
    // Lo que el relevo aceptó el 27-dic: refrescar uno de dos, pero solo
    // cuando el objeto es idéntico en los dos, y con el otro señalado.
    const i = indiceRepublicacion([
      doc({ id: 'a', estado: 'detectada' }),
      doc({ id: 'b', estado: 'en_preparacion' }),
    ])
    const r = resolverRepublicacion(i, nueva())
    expect(r.decision).toBe('actualiza')
    if (r.decision !== 'actualiza') return
    expect(r.doc_id).toBe('a')
    expect(r.duplicados).toEqual(['b'])
  })

  it('CLAVE: dos candidatos que NO dicen lo mismo van a verificar, no se elige uno', () => {
    const i = indiceRepublicacion([
      doc({ id: 'a', estado: 'detectada' }),
      doc({ id: 'b', estado: 'detectada', objeto: 'SUMINISTRO DE PAPELERIA' }),
    ])
    const r = resolverRepublicacion(i, nueva())
    expect(r.decision).toBe('por_verificar')
    if (r.decision !== 'por_verificar') return
    expect(r.motivo).toContain('no es el mismo en todos')
    expect(r.candidatos).toEqual(['a', 'b'])
  })

  it('y con UN solo candidato de objeto distinto sigue naciendo marcado', () => {
    // El matiz de los dos candidatos no revoca la regla de un solo candidato:
    // ahí sí nace, con el cartel, porque perder un proceso vivo es peor.
    const i = indiceRepublicacion([doc({ objeto: 'SUMINISTRO DE PAPELERIA' })])
    expect(resolverRepublicacion(i, nueva()).decision).toBe('posible_duplicado')
  })

  it('un solo candidato vivo no señala a nadie', () => {
    const i = indiceRepublicacion([doc({ id: 'solo', estado: 'detectada' })])
    const r = resolverRepublicacion(i, nueva())
    if (r.decision !== 'actualiza') throw new Error('debería actualizar')
    expect(r.duplicados).toEqual([])
  })

  it('los dos descartados: nace el nuevo una sola vez', () => {
    const i = indiceRepublicacion([
      doc({ id: 'a', estado: 'descartada', motivo_descarte: 'DUPLICADO' }),
      doc({ id: 'b', estado: 'descartada' }),
    ])
    const r = resolverRepublicacion(i, nueva())
    expect(r.decision).toBe('republicado')
    if (r.decision !== 'republicado') return
    expect(r.doc_id).toBe('a')
  })

  it('el objeto se compara normalizado: tildes y espacios no son identidad', () => {
    const i = indiceRepublicacion([doc({
      objeto: 'Prestación  de servicios de MANTENIMIENTO de la sede.',
    })])
    expect(resolverRepublicacion(i, nueva()).decision).toBe('actualiza')
  })
})

describe('republicados · la fecha en palabras', () => {
  it('arma el día completo', () => {
    expect(diaEnPalabras('2026-12-27T06:30:00-05:00')).toBe('27 de diciembre de 2026')
    expect(diaEnPalabras('2026-01-05')).toBe('5 de enero de 2026')
  })

  it('lo que no es una fecha no se inventa', () => {
    for (const v of [null, undefined, '', 'ayer', '2026-13-01']) {
      expect(diaEnPalabras(v), String(v)).toBeNull()
    }
  })
})
