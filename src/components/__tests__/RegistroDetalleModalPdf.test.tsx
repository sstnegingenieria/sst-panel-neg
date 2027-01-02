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

describe('RegistroDetalleModal — permiso completo en un PDF', () => {
  const U = 'https://ejemplo.test/completo.pdf'
  const N = 'https://ejemplo.test/refirmada.pdf'
  const unificacion = {
    estado: 'ok', motivo: null, apertura: { url: A }, cierre: { url: C },
    apertura_vigente_url: A, aperturas_descartadas: [],
  }
  const permiso = {
    pdf_url: A, pdf_apertura_url: A, pdf_cierre_url: C, pdf_unificado_url: U,
    data: cerrado, unificacion,
  }
  const enlacesDe = (nombre: RegExp) =>
    screen.queryAllByRole('link', { name: nombre }).map(a => a.getAttribute('href'))

  it('el completo lleva el visor; apertura y cierre son enlaces de soporte', () => {
    const marcar = abrir(permiso)
    expect(screen.getByRole('heading', { name: 'Permiso completo' })).toBeInTheDocument()
    expect(enlaces()).toEqual([U])
    expect(screen.getAllByRole('button', { name: 'Ver en panel' })).toHaveLength(1)
    expect(enlacesDe(/^Soporte: apertura$/)).toEqual([A])
    expect(enlacesDe(/^Soporte: cierre$/)).toEqual([C])
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'Soporte: cierre' }))
    expect(marcar).toHaveBeenCalledWith('f1')
  })

  it('apertura refirmada: avisa y la muestra como no incluida', () => {
    abrir({
      ...permiso,
      pdf_url: N,
      pdf_apertura_url: N,
      unificacion: { ...unificacion, apertura_vigente_url: N, aperturas_descartadas: [{ refirmada: true }] },
    })
    expect(screen.getByRole('status').textContent).toContain('usa la apertura original')
    expect(enlacesDe(/^Soporte: apertura$/)).toEqual([A])
    expect(enlacesDe(/^Soporte: apertura no incluida$/)).toEqual([N])
  })

  it('la nota de lo no incluido no afirma que sea posterior al cierre', () => {
    abrir({ ...permiso, unificacion: { ...unificacion, aperturas_descartadas: [{ refirmada: true }] } })
    const nota = screen.getByRole('status').textContent
    expect(nota).toContain('no consta que sea anterior al cierre')
    expect(nota).not.toContain('generada después')
  })

  it('el documento ya no trae el cierre: sigue el permiso completo, sin "en proceso"', () => {
    abrir({
      ...permiso,
      pdf_cierre_url: null,
      unificacion: { ...unificacion, aviso: { motivo: 'falta_cierre', detalle: null } },
    })
    expect(screen.getByRole('heading', { name: 'Permiso completo' })).toBeInTheDocument()
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status').textContent).toContain('ya no trae el PDF de cierre')
    expect(aviso()).toBeNull()
    expect(enlacesDe(/^Soporte: cierre$/)).toEqual([C])
  })

  it('cambió la apertura o el cierre: originales y "en proceso"', () => {
    abrir({ ...permiso, pdf_cierre_url: V })
    expect(screen.getByRole('status').textContent).toContain('Unificación en proceso')
    expect(enlaces()).toEqual([A, V])
    expect(screen.queryByText('Permiso completo')).toBeNull()
  })

  it('en revisión: muestra el motivo y los originales', () => {
    abrir({
      ...permiso,
      pdf_unificado_url: null,
      unificacion: { ...unificacion, estado: 'revisar', motivo: 'cierre_completo_ambiguo' },
    })
    expect(screen.getByRole('status').textContent).toContain('no se pudo separar')
    expect(enlaces()).toEqual([A, C])
  })

  it('cierre de la app anterior: un solo aviso, sin contradecirse', () => {
    abrir({
      pdf_url: V, data: cerrado,
      unificacion: { estado: 'revisar', motivo: 'cierre_app_anterior', apertura: null, cierre: null },
    })
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(aviso()).not.toBeNull()
  })
})
