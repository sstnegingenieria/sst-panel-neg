// Matriz responsable_iva × preselección de la modalidad de factura (dic-2026)
// + eslabón contratista ↔ proveedor por identificación.
import { describe, it, expect } from 'vitest'
import { politicaModalidadPorIva, idProveedorDeDocumento } from '../desgloseFactura'

describe('politicaModalidadPorIva — matriz', () => {
  it('«No» → preselecciona sin_iva (editable: todas permitidas)', () => {
    expect(politicaModalidadPorIva(false)).toEqual({
      preseleccion: 'sin_iva', permitidas: ['sin_iva', 'iva_total', 'aiu'],
    })
  })
  it('«Sí» → obliga a elegir entre iva_total y aiu, SIN default', () => {
    const p = politicaModalidadPorIva(true)
    expect(p.preseleccion).toBeUndefined()
    expect(p.permitidas).toEqual(['iva_total', 'aiu'])
  })
  it('desconocido → elección obligatoria sin default, como hoy', () => {
    const p = politicaModalidadPorIva(undefined)
    expect(p.preseleccion).toBeUndefined()
    expect(p.permitidas).toEqual(['sin_iva', 'iva_total', 'aiu'])
  })
})

describe('idProveedorDeDocumento — eslabón por identificación', () => {
  it('normaliza igual que el doc id de proveedores', () => {
    expect(idProveedorDeDocumento('860.090.222-3')).toBe('8600902223')
    expect(idProveedorDeDocumento('79 274 892')).toBe('79274892')
  })
  it('sin documento → null (desconocido)', () => {
    expect(idProveedorDeDocumento(undefined)).toBeNull()
    expect(idProveedorDeDocumento('')).toBeNull()
    expect(idProveedorDeDocumento('--')).toBeNull()
  })
})
