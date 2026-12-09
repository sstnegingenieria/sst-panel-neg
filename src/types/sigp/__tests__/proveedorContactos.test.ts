// Contactos múltiples por proveedor + responsable de IVA (dic-2026).
// Caso de referencia: Toxement con Diego Naranjo (Medellín) y Diego Garzón
// (Bogotá), ambos asesores válidos. Migración perezosa: el contacto singular
// se LEE como el primero de la lista; cero escrituras.
import { describe, it, expect } from 'vitest'
import {
  contactosDe, contactoVacio, payloadContactos, espejoContacto, hacerPredeterminado,
  mismosContactos, etiquetaContacto, errorContacto,
  responsableIvaDe, opcionResponsableIva, valorResponsableIva,
} from '../proveedor'
import { construirSnapshotProveedor, indiceContactoEnSnapshot } from '../ordenCompra'

const NARANJO = { nombre: 'DIEGO NARANJO', telefono: '3224600589', correo: 'dnaranjo@ejemplo.co', ciudad: 'Medellín' }
const GARZON = { nombre: 'Diego Garzón', telefono: '3000000000', correo: 'dgarzon@ejemplo.co', ciudad: 'Bogotá' }

describe('contactosDe — migración perezosa', () => {
  it('doc viejo (solo `contacto`): se lee como lista de un elemento', () => {
    const p = { contacto: { nombre: 'DIEGO NARANJO', telefono: '3224600589', correo: 'x@y.co' } }
    expect(contactosDe(p)).toEqual([{ nombre: 'DIEGO NARANJO', telefono: '3224600589', correo: 'x@y.co' }])
  })
  it('con `contactos` presente, la lista manda (el espejo se ignora)', () => {
    const p = { contacto: { nombre: 'OTRO', telefono: '', correo: '' }, contactos: [GARZON, NARANJO] }
    expect(contactosDe(p).map(c => c.nombre)).toEqual(['Diego Garzón', 'DIEGO NARANJO'])
  })
  it('contacto AUSENTE o null → [] (jamás [undefined])', () => {
    expect(contactosDe({})).toEqual([])
    expect(contactosDe({ contacto: null })).toEqual([])
    expect(contactosDe({ contacto: undefined, contactos: undefined })).toEqual([])
  })
  it('contacto totalmente VACÍO (22 de 178 en el censo) → []', () => {
    expect(contactosDe({ contacto: { nombre: '', telefono: '', correo: '' } })).toEqual([])
    expect(contactosDe({ contacto: { nombre: '  ', telefono: ' ', correo: '' } })).toEqual([])
  })
  it('contacto SIN nombre pero con teléfono/correo (151 de 178) se CONSERVA', () => {
    expect(contactosDe({ contacto: { nombre: '', telefono: '6011234567', correo: '' } }))
      .toEqual([{ nombre: '', telefono: '6011234567', correo: '' }])
  })
  it('filtra vacíos dentro de `contactos` y recorta textos', () => {
    const p = { contactos: [{ nombre: ' A ', telefono: '', correo: '' }, { nombre: '', telefono: '', correo: '' }] }
    expect(contactosDe(p)).toEqual([{ nombre: 'A', telefono: '', correo: '' }])
  })
  it('contactoVacio reconoce ciudad/cargo como dato', () => {
    expect(contactoVacio({ nombre: '', telefono: '', correo: '', ciudad: 'Cali' })).toBe(false)
    expect(contactoVacio(undefined)).toBe(true)
  })
})

describe('espejo derivado y predeterminado (índice 0)', () => {
  it('payloadContactos: lista sin vacíos + espejo = [0]', () => {
    const r = payloadContactos([GARZON, { nombre: '', telefono: '', correo: '' }, NARANJO])
    expect(r.contactos).toHaveLength(2)
    expect(r.contacto).toEqual(GARZON)
  })
  it('lista vacía → espejo vacío (los lectores viejos no se rompen)', () => {
    expect(payloadContactos([]).contacto).toEqual({ nombre: '', telefono: '', correo: '' })
    expect(espejoContacto([])).toEqual({ nombre: '', telefono: '', correo: '' })
  })
  it('★ Hacer predeterminado mueve al índice 0 sin perder a nadie', () => {
    const l = [NARANJO, GARZON, { nombre: 'C', telefono: '', correo: '' }]
    expect(hacerPredeterminado(l, 1).map(c => c.nombre)).toEqual(['Diego Garzón', 'DIEGO NARANJO', 'C'])
    expect(hacerPredeterminado(l, 2).map(c => c.nombre)).toEqual(['C', 'DIEGO NARANJO', 'Diego Garzón'])
    expect(hacerPredeterminado(l, 0)).toEqual(l)
    expect(hacerPredeterminado(l, 9)).toEqual(l)
  })
  it('mismosContactos: editar solo la razón social NO materializa la lista', () => {
    const viejo = { contacto: { nombre: 'X', telefono: '1', correo: '' } }
    expect(mismosContactos(contactosDe(viejo), contactosDe(viejo))).toBe(true)
    expect(mismosContactos([...contactosDe(viejo), GARZON], contactosDe(viejo))).toBe(false)
  })
  it('etiqueta del selector muestra la CIUDAD', () => {
    expect(etiquetaContacto(GARZON)).toBe('Diego Garzón — Bogotá')
    expect(etiquetaContacto({ nombre: '', telefono: '311', correo: '' })).toBe('311')
  })
  it('nombre obligatorio en un contacto con datos; la fila vacía no es error', () => {
    expect(errorContacto({ nombre: '', telefono: '3', correo: '' })).toMatch(/nombre/)
    expect(errorContacto({ nombre: '', telefono: '', correo: '' })).toBeNull()
    expect(errorContacto(GARZON)).toBeNull()
  })
})

describe('snapshot de la OC congela el contacto ELEGIDO (Toxement)', () => {
  const toxement = {
    identificacion: '8600902223', razon_social: 'TOXEMENT S.A.', tipo_identificacion: 'nit',
    contacto: NARANJO, contactos: [NARANJO, GARZON],
  }
  it('sin elegir → el predeterminado (Naranjo — Medellín)', () => {
    expect(construirSnapshotProveedor(toxement)).toEqual({
      identificacion: '8600902223', razon_social: 'TOXEMENT S.A.', tipo_identificacion: 'nit',
      contacto_nombre: 'DIEGO NARANJO', contacto_telefono: '3224600589',
      contacto_correo: 'dnaranjo@ejemplo.co', contacto_ciudad: 'Medellín',
    })
  })
  it('obra de Bogotá → se elige Garzón y eso se congela', () => {
    const s = construirSnapshotProveedor(toxement, GARZON)
    expect(s.contacto_nombre).toBe('Diego Garzón')
    expect(s.contacto_ciudad).toBe('Bogotá')
  })
  it('doc viejo con contacto vacío → snapshot sin claves de contacto', () => {
    const s = construirSnapshotProveedor({ identificacion: '1', razon_social: 'R', contacto: { nombre: '', telefono: '', correo: '' } })
    expect(Object.keys(s).sort()).toEqual(['identificacion', 'razon_social'])
  })
  it('whitelist: claves desconocidas (bancarias, responsable_iva) jamás entran', () => {
    const s = construirSnapshotProveedor({ ...toxement, numero_cuenta: '123', responsable_iva: true } as never)
    expect(Object.keys(s)).not.toContain('numero_cuenta')
    expect(Object.keys(s)).not.toContain('responsable_iva')
  })
  it('re-elegir al editar: ubica el contacto congelado en la lista', () => {
    const s = construirSnapshotProveedor(toxement, GARZON)
    expect(indiceContactoEnSnapshot(contactosDe(toxement), s)).toBe(1)
    expect(indiceContactoEnSnapshot(contactosDe(toxement), undefined)).toBe(0)
  })
})

describe('responsable_iva — ausente = desconocido, sin escribir defaults', () => {
  it('solo true/false literales cuentan', () => {
    expect(responsableIvaDe({ responsable_iva: true })).toBe(true)
    expect(responsableIvaDe({ responsable_iva: false })).toBe(false)
    expect(responsableIvaDe({})).toBeUndefined()
    expect(responsableIvaDe({ responsable_iva: 'si' })).toBeUndefined()
    expect(responsableIvaDe(null)).toBeUndefined()
  })
  it('selector Sí / No / Sin confirmar ↔ valor (Sin confirmar = no escribir)', () => {
    expect(opcionResponsableIva(true)).toBe('si')
    expect(opcionResponsableIva(false)).toBe('no')
    expect(opcionResponsableIva(undefined)).toBe('sin_confirmar')
    expect(valorResponsableIva('si')).toBe(true)
    expect(valorResponsableIva('no')).toBe(false)
    expect(valorResponsableIva('sin_confirmar')).toBeNull()
  })
})
