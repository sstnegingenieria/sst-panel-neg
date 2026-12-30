import { describe, it, expect } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import { sinRevisar } from '../sinRevisar'
import type { Licitacion } from '../../../types/sigp/licitacion'

const creado = (iso: string) => Timestamp.fromDate(new Date(`${iso}T15:00:00Z`))

const proceso = (extra: Record<string, unknown> = {}): Licitacion => ({
  estado: 'detectada', origen: 'secop_ii', radar: { fase: null },
  numero_proceso: 'N-1', consecutivo: '', cronograma: { cierre: null },
  url_proceso: 'https://community.secop.gov.co/x', id_secop: 'CO1.X.1',
  creado_en: creado('2026-12-20'),
  ...extra,
} as unknown as Licitacion)

describe('sinRevisar — el contador del menú', () => {
  it('cuenta lo que está en el Radar y dice desde cuándo espera el más antiguo', () => {
    const r = sinRevisar([
      proceso({ creado_en: creado('2026-12-20') }),
      proceso({ creado_en: creado('2026-12-17') }),
      proceso({ creado_en: creado('2026-12-28') }),
    ], '2026-12-29')
    expect(r).toEqual({ cuantos: 3, desde: '2026-12-17', dias: 12 })
  })

  it('no cuenta lo admitido, lo descartado, lo histórico, las pruebas ni lo cancelado', () => {
    const r = sinRevisar([
      proceso(),
      proceso({ estado: 'en_evaluacion' }),
      proceso({ estado: 'descartada' }),
      proceso({ migrado: true }),
      proceso({ de_prueba: true }),
      proceso({ estado_fuente: 'cancelado' }),
    ], '2026-12-29')
    expect(r.cuantos).toBe(1)
  })

  it('sin nada que revisar no inventa antigüedad', () => {
    expect(sinRevisar([], '2026-12-29')).toEqual({ cuantos: 0, desde: null, dias: null })
  })

  it('un documento sin `creado_en` cuenta, pero no fija la antigüedad', () => {
    const r = sinRevisar([proceso({ creado_en: undefined })], '2026-12-29')
    expect(r).toEqual({ cuantos: 1, desde: null, dias: null })
  })
})
