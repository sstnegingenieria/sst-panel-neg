// Reportes: un permiso con dos PDF ofrece los dos, en la tabla y al exportar.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'

const estado = vi.hoisted(() => ({
  docs: [] as { id: string; data: Record<string, unknown> }[],
  hojas: [] as Record<string, unknown>[][],
}))
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  doc: () => ({}),
  updateDoc: async () => {},
  getDocs: async () => ({ docs: estado.docs.map(d => ({ id: d.id, data: () => d.data })) }),
}))
vi.mock('../firebase/config', () => ({ db: {}, auth: { currentUser: null } }))
vi.mock('xlsx', () => ({
  utils: {
    json_to_sheet: (filas: Record<string, unknown>[]) => { estado.hojas.push(filas); return {} },
    book_new: () => ({}),
    book_append_sheet: () => {},
  },
  writeFile: () => {},
}))

import Reportes from './Reportes'

const f = (obra: string, extra: Record<string, unknown>) =>
  ({ tipo: 'permiso_alturas', obra_nombre: obra, user_nombre: 'T', data: {}, ...extra })
const filaDe = (obra: string) => screen.getAllByRole('row').find(r => within(r).queryByText(obra))!
const enlaces = (obra: string) =>
  within(filaDe(obra)).queryAllByRole('link').map(a => [a.textContent, a.getAttribute('href')])

describe('Reportes — PDF de cierre', () => {
  beforeEach(() => {
    estado.hojas = []
    estado.docs = [
      { id: 'dos', data: f('Dos PDF', { pdf_url: 'https://x/a', pdf_apertura_url: 'https://x/a', pdf_cierre_url: 'https://x/c' }) },
      { id: 'uno', data: f('Uno solo', { pdf_url: 'https://x/u' }) },
      { id: 'nada', data: f('Sin PDF', {}) },
    ]
  })

  it('la tabla enlaza apertura y cierre; los demás quedan como antes', async () => {
    render(<Reportes />)
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())
    expect(enlaces('Dos PDF')).toEqual([['Apertura', 'https://x/a'], ['Cierre', 'https://x/c']])
    expect(enlaces('Uno solo')).toEqual([['Ver PDF', 'https://x/u']])
    expect(enlaces('Sin PDF')).toEqual([])
  })

  it('el Excel lleva la columna del PDF de cierre', async () => {
    render(<Reportes />)
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())
    fireEvent.click(screen.getByText(/Excel \(\.xlsx\)/))
    const porObra = Object.fromEntries(estado.hojas[0].map(r => [r['Obra / Proyecto'], r]))
    expect(porObra['Dos PDF']['URL PDF']).toBe('https://x/a')
    expect(porObra['Dos PDF']['URL PDF cierre']).toBe('https://x/c')
    expect(porObra['Uno solo']['URL PDF cierre']).toBe('')
  })
})
