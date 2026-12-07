// Rótulo de identificación en los PDFs (decisión 01-dic-2026).
import { describe, it, expect } from 'vitest'
import {
  identificacionPdf, rotuloIdentificacionDe, TEXTO_IDENTIFICACION_EN_TRAMITE,
} from '../rotuloIdentificacion'
import { camposIdentClienteSnapshot } from '../../../types/sigp/proyecto'

describe('rotuloIdentificacionDe — por tipo', () => {
  it('NIT / C.C. / C.E.', () => {
    expect(rotuloIdentificacionDe('nit')).toBe('NIT')
    expect(rotuloIdentificacionDe('cc')).toBe('C.C.')
    expect(rotuloIdentificacionDe('ce')).toBe('C.E.')
  })
  it('tipo ausente: NIT para clientes (migración perezosa) / genérico para OC legacy', () => {
    expect(rotuloIdentificacionDe(undefined)).toBe('NIT')
    expect(rotuloIdentificacionDe(undefined, 'generico')).toBe('IDENTIFICACIÓN')
  })
  it('tipo desconocido jamás se adivina', () => {
    expect(rotuloIdentificacionDe('pasaporte')).toBe('IDENTIFICACIÓN')
  })
})

describe('identificacionPdf — qué imprime la fila', () => {
  it('cliente con cédula → «C.C.» + número', () => {
    expect(identificacionPdf({ numero: '79.274.892', tipo: 'cc' }))
      .toEqual({ rotulo: 'C.C.', valor: '79.274.892', enTramite: false })
  })
  it('cliente con NIT (histórico sin tipo) → «NIT»', () => {
    expect(identificacionPdf({ numero: '900.975.870-1' }))
      .toEqual({ rotulo: 'NIT', valor: '900.975.870-1', enTramite: false })
  })
  it('identificación en trámite → «Identificación en trámite» EN LUGAR del número (antes se omitía)', () => {
    expect(identificacionPdf({ numero: '', tipo: 'nit', pendiente: true }))
      .toEqual({ rotulo: 'NIT', valor: TEXTO_IDENTIFICACION_EN_TRAMITE, enTramite: true })
    expect(TEXTO_IDENTIFICACION_EN_TRAMITE).toBe('Identificación en trámite')
  })
  it('la marca gana aunque hubiera un número viejo', () => {
    expect(identificacionPdf({ numero: '123', pendiente: true })?.valor).toBe('Identificación en trámite')
  })
  it('sin número ni marca → null (la fila se omite, como siempre)', () => {
    expect(identificacionPdf({ numero: '' })).toBeNull()
    expect(identificacionPdf({})).toBeNull()
  })
})

describe('snapshot del proyecto congela tipo y marca (para corte y cronograma)', () => {
  it('cc + pendiente', () => {
    expect(camposIdentClienteSnapshot({ tipo: 'cc', pendiente: true }))
      .toEqual({ cliente_tipo_identificacion: 'cc', cliente_identificacion_pendiente: true })
  })
  it('jamás escribe pendiente=false ni tipos desconocidos', () => {
    expect(camposIdentClienteSnapshot({ tipo: 'xx', pendiente: false })).toEqual({})
    expect(camposIdentClienteSnapshot(undefined)).toEqual({})
  })
})
