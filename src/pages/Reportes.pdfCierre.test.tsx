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

  it('el Excel lleva el PDF del permiso y sus soportes', async () => {
    render(<Reportes />)
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())
    fireEvent.click(screen.getByText(/Excel \(\.xlsx\)/))
    const porObra = Object.fromEntries(estado.hojas[0].map(r => [r['Obra / Proyecto'], r]))
    expect(porObra['Dos PDF']['PDF del permiso']).toBe('https://x/a')
    expect(porObra['Dos PDF']['Soporte apertura']).toBe('https://x/a')
    expect(porObra['Dos PDF']['Soporte cierre']).toBe('https://x/c')
    expect(porObra['Dos PDF']['Estado de unificación']).toBe('')
    expect(porObra['Uno solo']['PDF del permiso']).toBe('https://x/u')
    expect(porObra['Uno solo']['Soporte cierre']).toBe('')
  })
})

describe('Reportes — permiso unificado', () => {
  const lados = { pdf_url: 'https://x/a', pdf_apertura_url: 'https://x/a', pdf_cierre_url: 'https://x/c' }
  const unificacion = {
    estado: 'ok', apertura: { url: 'https://x/a' }, cierre: { url: 'https://x/c' },
    apertura_vigente_url: 'https://x/a', aperturas_descartadas: [],
  }
  const unificado = { ...lados, pdf_unificado_url: 'https://x/todo', pdf_unificado_sha256: 'ab12', unificacion }

  beforeEach(() => {
    estado.hojas = []
    estado.docs = [
      { id: 'ok', data: f('Unificado', unificado) },
      { id: 'viejo', data: f('Desactualizado', { ...unificado, pdf_cierre_url: 'https://x/c2' }) },
      {
        id: 'rev',
        data: f('Por revisar', {
          ...lados, unificacion: { ...unificacion, estado: 'revisar', motivo: 'pdf_ilegible' },
        }),
      },
    ]
  })

  it('el enlace principal es el permiso completo; si cambió algo, los originales', async () => {
    render(<Reportes />)
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())
    expect(enlaces('Unificado')).toEqual([
      ['Permiso completo', 'https://x/todo'], ['Apertura', 'https://x/a'], ['Cierre', 'https://x/c'],
    ])
    expect(enlaces('Desactualizado')).toEqual([['Apertura', 'https://x/a'], ['Cierre', 'https://x/c2']])
    expect(enlaces('Por revisar')).toEqual([['Apertura', 'https://x/a'], ['Cierre', 'https://x/c']])
  })

  it('sin el cierre en el documento, el completo se sigue mostrando como tal', async () => {
    estado.docs = [{
      id: 'sin', data: f('Sin cierre', {
        ...unificado, pdf_cierre_url: null,
        unificacion: { ...unificacion, aviso: { motivo: 'falta_cierre', detalle: null } },
      }),
    }]
    render(<Reportes />)
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())
    expect(enlaces('Sin cierre')).toEqual([
      ['Permiso completo', 'https://x/todo'], ['Apertura', 'https://x/a'], ['Cierre', 'https://x/c'],
    ])
    fireEvent.click(screen.getByText(/Excel \(\.xlsx\)/))
    expect(estado.hojas[0][0]).toMatchObject({
      'Soporte cierre': 'https://x/c',
      'Estado de unificación': 'Unificado (el registro ya no trae el PDF de cierre)',
    })
  })

  it('el Excel lleva estado de unificación y SHA-256', async () => {
    render(<Reportes />)
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())
    fireEvent.click(screen.getByText(/Excel \(\.xlsx\)/))
    const porObra = Object.fromEntries(estado.hojas[0].map(r => [r['Obra / Proyecto'], r]))
    expect(porObra['Unificado']).toMatchObject({
      'PDF del permiso': 'https://x/todo',
      'Soporte apertura': 'https://x/a',
      'Soporte cierre': 'https://x/c',
      'Estado de unificación': 'Unificado',
      'SHA-256': 'ab12',
    })
    expect(porObra['Desactualizado']).toMatchObject({
      'PDF del permiso': 'https://x/a', 'Estado de unificación': 'En proceso', 'SHA-256': '',
    })
    expect(porObra['Por revisar']['Estado de unificación']).toBe('Por revisar: uno de los PDF no se pudo leer.')
  })
})
