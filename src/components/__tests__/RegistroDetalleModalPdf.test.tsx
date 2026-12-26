import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import RegistroDetalleModal from '../RegistroDetalleModal'
import { normalizarDoc } from '../../types/formulario'

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { nombre: 'SST', rol: 'sst' } }),
}))

const A = 'https://ejemplo.test/apertura.pdf'
const C = 'https://ejemplo.test/cierre.pdf'
const V = 'https://ejemplo.test/viejo.pdf'
const cerrado = { fase_permiso: 'completado', condicion_final: 'Favorable' }
const abierto = { fase_permiso: 'apertura' }

function abrir(raw: Record<string, unknown>, onPdfDescargado = vi.fn()) {
  render(
    <RegistroDetalleModal
      formulario={normalizarDoc('f1', { tipo: 'permiso_alturas', ...raw })}
      onClose={vi.fn()}
      onVistobueno={vi.fn()}
      onPdfDescargado={onPdfDescargado}
    />,
  )
  return onPdfDescargado
}

const enlaces = () =>
  screen.queryAllByRole('link', { name: /abrir/i }).map(a => a.getAttribute('href'))
const titulos = () =>
  screen.queryAllByRole('heading', { name: /^(documento pdf|pdf de )/i }).map(h => h.textContent)
const aviso = () => screen.queryByText('Cierre pendiente de subir.')

describe('RegistroDetalleModal — PDF del permiso', () => {
  it('permiso viejo abierto, solo pdf_url: un documento, como antes', () => {
    abrir({ pdf_url: V, data: abierto })
    expect(titulos()).toEqual(['Documento PDF'])
    expect(enlaces()).toEqual([V])
    expect(aviso()).toBeNull()
  })

  it('permiso viejo sin fase ni datos de cierre: sin aviso', () => {
    abrir({ pdf_url: V })
    expect(enlaces()).toEqual([V])
    expect(aviso()).toBeNull()
  })

  it('permiso viejo cerrado: muestra su PDF y avisa que falta el de cierre', () => {
    abrir({ pdf_url: V, data: cerrado })
    expect(enlaces()).toEqual([V])
    expect(aviso()).not.toBeNull()
    expect(screen.getByRole('status').textContent).toContain('puede venir dentro')
  })

  it('viejo bien cerrado (ya subió): nota neutra, no "pendiente"', () => {
    abrir({ pdf_url: V, data: cerrado, fecha_cierre_servidor: {} })
    expect(enlaces()).toEqual([V])
    expect(aviso()).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('se subió dentro')
  })

  it('app sin actualizar corrige un permiso nuevo: se ven los dos PDF', () => {
    abrir({ pdf_url: V, pdf_apertura_url: A, data: abierto })
    expect(titulos()).toEqual(['PDF de apertura', 'Documento PDF (otra versión)'])
    expect(enlaces()).toEqual([A, V])
    expect(aviso()).toBeNull()
  })

  it('app sin actualizar cierra un permiso nuevo: no oculta el PDF del cierre', () => {
    abrir({ pdf_url: V, pdf_apertura_url: A, data: cerrado, fecha_cierre_servidor: {} })
    expect(enlaces()).toEqual([A, V])
    expect(aviso()).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('se subió dentro')
  })

  it('nuevo abierto: solo apertura', () => {
    abrir({ pdf_url: A, pdf_apertura_url: A, data: abierto })
    expect(titulos()).toEqual(['PDF de apertura'])
    expect(enlaces()).toEqual([A])
    expect(aviso()).toBeNull()
  })

  it('nuevo cerrado: apertura y cierre, y abrir cualquiera marca la descarga', () => {
    const marcar = abrir({ pdf_url: A, pdf_apertura_url: A, pdf_cierre_url: C, data: cerrado })
    expect(titulos()).toEqual(['PDF de apertura', 'PDF de cierre'])
    expect(enlaces()).toEqual([A, C])
    expect(aviso()).toBeNull()
    fireEvent.click(screen.getAllByRole('link', { name: /abrir/i })[1])
    expect(marcar).toHaveBeenCalledWith('f1')
  })

  it('cada documento tiene su propia vista previa', () => {
    abrir({ pdf_apertura_url: A, pdf_cierre_url: C, data: cerrado })
    fireEvent.click(screen.getAllByRole('button', { name: 'Ver en panel' })[1])
    expect(screen.getByTitle('Vista previa: PDF de cierre').getAttribute('src')).toBe(C)
    expect(screen.queryByTitle('Vista previa: PDF de apertura')).toBeNull()
  })

  it('cerrado con apertura y sin cierre: aviso, sin la nota de permisos anteriores', () => {
    abrir({ pdf_url: A, pdf_apertura_url: A, data: cerrado })
    expect(enlaces()).toEqual([A])
    expect(aviso()).not.toBeNull()
    expect(screen.getByRole('status').textContent).not.toContain('puede venir dentro')
  })

  it('pdf_url igual al de cierre no se repite', () => {
    abrir({ pdf_url: C, pdf_cierre_url: C, data: cerrado })
    expect(titulos()).toEqual(['PDF de cierre'])
    expect(enlaces()).toEqual([C])
  })

  it('cerrado sin ningún PDF: aviso y sin errores', () => {
    abrir({ data: cerrado, pdf_url: null, pdf_cierre_url: '' })
    expect(enlaces()).toEqual([])
    expect(aviso()).not.toBeNull()
  })

  it('un formulario que no es permiso no cambia', () => {
    abrir({ tipo: 'ats', pdf_url: V })
    expect(titulos()).toEqual(['Documento PDF'])
    expect(enlaces()).toEqual([V])
    expect(aviso()).toBeNull()
  })
})

describe('RegistroDetalleModal — firmas que no llegaron como dato', () => {
  const avisos = () => screen.queryAllByRole('alert').map(a => a.textContent)

  it('avisa en la apertura y en el cierre', () => {
    abrir({ pdf_apertura_url: A, pdf_cierre_url: C, data: cerrado,
      firmas_apertura_sin_dato: true, firma_cierre_sin_dato: true })
    expect(avisos()).toEqual([
      'Firmas no recuperables como dato: revisa el PDF de apertura',
      'Firma de cierre no recuperable como dato: revisa el PDF de cierre',
    ])
  })

  it('sin las marcas, o quitadas por una corrección, no avisa', () => {
    abrir({ pdf_apertura_url: A, data: abierto, firmas_apertura_sin_dato: false })
    expect(avisos()).toEqual([])
  })
})
