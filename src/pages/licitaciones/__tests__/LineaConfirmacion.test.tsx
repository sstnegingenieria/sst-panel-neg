// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import LineaConfirmacion from '../LineaConfirmacion'

afterEach(cleanup)
const de = (respuesta: 'publicado' | 'deshecho', via?: 'buscador') =>
  ({ respuesta, por_nombre: 'Ana', via })

describe('la línea de «ya está publicado»', () => {
  it('dice quién y cuándo, y se puede deshacer', () => {
    const deshacer = vi.fn()
    render(<LineaConfirmacion respuesta={de('publicado')} fecha="28 de diciembre"
      onDeshacer={deshacer} />)
    expect(screen.getByText(/Confirmado en SECOP por/).textContent).toContain('Ana · 28 de diciembre')
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    expect(deshacer).toHaveBeenCalledOnce()
  })

  it('lo que encontró el buscador se deshace igual', () => {
    const deshacer = vi.fn()
    render(<LineaConfirmacion respuesta={de('publicado', 'buscador')} fecha="hoy"
      onDeshacer={deshacer} />)
    expect(screen.getByText(/Lo encontró el buscador/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    expect(deshacer).toHaveBeenCalledOnce()
  })

  it('deshecho: queda dicho quién y cuándo', () => {
    render(<LineaConfirmacion respuesta={de('deshecho')} fecha="hoy" onDeshacer={vi.fn()} />)
    expect(screen.getByText(/Se deshizo «Ya está publicado»/).textContent).toContain('Ana · hoy')
    expect(screen.queryByRole('button')).toBeNull()
  })
})
