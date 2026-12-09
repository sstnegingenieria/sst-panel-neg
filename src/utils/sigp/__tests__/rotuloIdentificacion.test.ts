// Rótulo de identificación en los PDFs (decisión 01-dic-2026).
import { describe, it, expect } from 'vitest'
import {
  identificacionPdf, identificacionEnLinea, rotuloIdentificacionDe, TEXTO_IDENTIFICACION_EN_TRAMITE,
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
  // Regla de Giovanny (07-dic-2026): pendiente → «<TIPO>: En trámite» con tipo
  // explícito; «IDENTIFICACIÓN: En trámite» sin tipo. JAMÁS se deduce NIT.
  it('tipo EXPLÍCITO + pendiente → su rótulo y «En trámite» (antes se omitía)', () => {
    expect(identificacionPdf({ numero: '', tipo: 'nit', pendiente: true }))
      .toEqual({ rotulo: 'NIT', valor: 'En trámite', enTramite: true })
    expect(identificacionPdf({ tipo: 'cc', pendiente: true }))
      .toEqual({ rotulo: 'C.C.', valor: 'En trámite', enTramite: true })
    expect(identificacionPdf({ tipo: 'ce', pendiente: true }))
      .toEqual({ rotulo: 'C.E.', valor: 'En trámite', enTramite: true })
    expect(TEXTO_IDENTIFICACION_EN_TRAMITE).toBe('En trámite')
  })
  it('tipo AUSENTE + pendiente → «IDENTIFICACIÓN: En trámite» (no se deduce NIT)', () => {
    expect(identificacionPdf({ numero: '', pendiente: true }))
      .toEqual({ rotulo: 'IDENTIFICACIÓN', valor: 'En trámite', enTramite: true })
    // ni siquiera con la migración perezosa de clientes pedida explícitamente
    expect(identificacionPdf({ pendiente: true, tipoAusente: 'nit' })?.rotulo).toBe('IDENTIFICACIÓN')
    expect(identificacionPdf({ tipo: null, pendiente: true })?.rotulo).toBe('IDENTIFICACIÓN')
    expect(identificacionPdf({ tipo: '', pendiente: true })?.rotulo).toBe('IDENTIFICACIÓN')
  })
  it('tipo desconocido + pendiente → genérico, jamás se adivina', () => {
    expect(identificacionPdf({ tipo: 'pasaporte', pendiente: true })?.rotulo).toBe('IDENTIFICACIÓN')
  })
  it('la marca gana aunque hubiera un número viejo', () => {
    expect(identificacionPdf({ numero: '123', tipo: 'nit', pendiente: true }))
      .toEqual({ rotulo: 'NIT', valor: 'En trámite', enTramite: true })
    expect(identificacionPdf({ numero: '123', pendiente: true })?.rotulo).toBe('IDENTIFICACIÓN')
  })
  it('sin marca, el tipo ausente sigue siendo NIT (migración perezosa de clientes)', () => {
    expect(identificacionPdf({ numero: '900.975.870-1' })?.rotulo).toBe('NIT')
    expect(identificacionPdf({ numero: '900.975.870-1', pendiente: false })?.rotulo).toBe('NIT')
  })
  it('sin número ni marca → null (la fila se omite, como siempre)', () => {
    expect(identificacionPdf({ numero: '' })).toBeNull()
    expect(identificacionPdf({})).toBeNull()
  })
})

describe('identificacionEnLinea — encabezado del cronograma', () => {
  it('con número: «C.C. 79.274.892» (sin dos puntos, como antes)', () => {
    expect(identificacionEnLinea(identificacionPdf({ numero: '79.274.892', tipo: 'cc' })!)).toBe('C.C. 79.274.892')
  })
  it('pendiente con tipo explícito: «NIT: En trámite» / «C.C.: En trámite»', () => {
    expect(identificacionEnLinea(identificacionPdf({ tipo: 'nit', pendiente: true })!)).toBe('NIT: En trámite')
    expect(identificacionEnLinea(identificacionPdf({ tipo: 'cc', pendiente: true })!)).toBe('C.C.: En trámite')
  })
  it('pendiente sin tipo: «IDENTIFICACIÓN: En trámite»', () => {
    expect(identificacionEnLinea(identificacionPdf({ pendiente: true })!)).toBe('IDENTIFICACIÓN: En trámite')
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
