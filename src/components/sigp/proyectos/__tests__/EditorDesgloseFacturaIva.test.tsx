// Preselección de la modalidad por responsable_iva del proveedor homónimo del
// contratista (lookup perezoso por identificación, dic-2026).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'

const getDocMock = vi.fn()
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, col: string, id: string) => ({ path: `${col}/${id}` }),
  // La falla se lanza AQUÍ (no desde vi.fn): vitest 4 reporta como error del
  // test una promesa rechazada devuelta por un vi.fn aunque el código la maneje.
  getDoc: async (ref: { path: string }) => {
    const r = await getDocMock(ref.path)
    if (r === 'FALLA') throw Object.assign(new Error('permission-denied'), { code: 'permission-denied' })
    return r
  },
}))
vi.mock('../../../../firebase/config', () => ({ db: {} }))

import EditorDesgloseFactura from '../EditorDesgloseFactura'
import type { ModalidadFactura, ComponentesFactura } from '../../../../types/sigp/desgloseFactura'

const snap = (data: Record<string, unknown> | null) => ({
  exists: () => data !== null, data: () => data ?? undefined,
})

function Harness({ documento, inicial }: { documento?: string; inicial?: ModalidadFactura }) {
  const [m, setM] = useState<ModalidadFactura | undefined>(inicial)
  const [c, setC] = useState<ComponentesFactura>({})
  return (
    <>
      <EditorDesgloseFactura nombre="t" modalidad={m} onModalidad={setM} componentes={c}
        onComponentes={setC} campoSinIva={<span>campo-sin-iva</span>} contratistaDocumento={documento} />
      <output data-testid="modalidad">{m ?? 'ninguna'}</output>
    </>
  )
}

const radio = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement

beforeEach(() => getDocMock.mockReset())

describe('EditorDesgloseFactura × responsable_iva', () => {
  it('«No» → preselecciona sin_iva (editable)', async () => {
    getDocMock.mockResolvedValue(snap({ razon_social: 'TOXEMENT', responsable_iva: false }))
    render(<Harness documento="860.090.222-3" />)
    await waitFor(() => expect(screen.getByTestId('modalidad').textContent).toBe('sin_iva'))
    expect(getDocMock).toHaveBeenCalledWith('proveedores/8600902223')
    expect(radio(/AIU/).disabled).toBe(false)              // sigue siendo editable
  })

  it('«Sí» → sin default y sin_iva NO elegible', async () => {
    getDocMock.mockResolvedValue(snap({ razon_social: 'TOXEMENT', responsable_iva: true }))
    render(<Harness documento="8600902223" />)
    await waitFor(() => expect(radio(/Sin IVA/).disabled).toBe(true))
    expect(screen.getByTestId('modalidad').textContent).toBe('ninguna')
    expect(radio(/IVA sobre el total/).disabled).toBe(false)
    expect(radio(/AIU/).disabled).toBe(false)
  })

  it('«Sí» con modalidad sin_iva YA elegida (corrección) → no se bloquea, avisa', async () => {
    getDocMock.mockResolvedValue(snap({ razon_social: 'X', responsable_iva: true }))
    render(<Harness documento="1" inicial="sin_iva" />)
    await waitFor(() => expect(screen.getByText(/responsable de IVA y esta preliquidación dice/)).toBeTruthy())
    expect(radio(/Sin IVA/).disabled).toBe(false)
    expect(screen.getByTestId('modalidad').textContent).toBe('sin_iva')
  })

  it('«No» NO pisa una modalidad ya elegida', async () => {
    getDocMock.mockResolvedValue(snap({ responsable_iva: false }))
    render(<Harness documento="1" inicial="aiu" />)
    await waitFor(() => expect(getDocMock).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 0))
    expect(screen.getByTestId('modalidad').textContent).toBe('aiu')
  })

  it('contratista SIN proveedor homónimo → como hoy (sin default)', async () => {
    getDocMock.mockResolvedValue(snap(null))
    render(<Harness documento="999" />)
    await waitFor(() => expect(getDocMock).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 0))
    expect(screen.getByTestId('modalidad').textContent).toBe('ninguna')
    expect(radio(/Sin IVA/).disabled).toBe(false)
  })

  it('proveedor sin responsable_iva (desconocido) → como hoy', async () => {
    getDocMock.mockResolvedValue(snap({ razon_social: 'X' }))
    render(<Harness documento="1" />)
    await waitFor(() => expect(getDocMock).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 0))
    expect(screen.getByTestId('modalidad').textContent).toBe('ninguna')
  })

  it('lectura fallida → degradación silenciosa a desconocido', async () => {
    getDocMock.mockReturnValue('FALLA')
    render(<Harness documento="1" />)
    await waitFor(() => expect(getDocMock).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 0))
    expect(screen.getByTestId('modalidad').textContent).toBe('ninguna')
    expect(radio(/Sin IVA/).disabled).toBe(false)
  })

  it('sin contratista_documento → no hay lectura, como hoy', async () => {
    render(<Harness />)
    await new Promise(r => setTimeout(r, 0))
    expect(getDocMock).not.toHaveBeenCalled()
    expect(screen.getByTestId('modalidad').textContent).toBe('ninguna')
  })
})
