// @vitest-environment jsdom
// Modo prueba: nada se guarda ni se acusa. Quien guarda es la entrega automática.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import PuertaBuscador from '../PuertaBuscador'

const estado = vi.hoisted(() => ({
  licitaciones: [] as Record<string, unknown>[],
  escrito: [] as Record<string, unknown>[],
}))

vi.mock('../../../firebase/config', () => ({ db: {}, auth: {} }))
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'u1', nombre: 'Persona', rol: 'operacion_comercial' } }),
}))
vi.mock('firebase/firestore', async original => ({
  ...await original<typeof import('firebase/firestore')>(),
  doc: () => ({}),
  runTransaction: async (_db: unknown, f: (tx: unknown) => Promise<unknown>) => f({
    get: async () => ({ exists: () => false, data: () => estado.licitaciones[0] }),
    set: (_r: unknown, d: Record<string, unknown>) => { estado.escrito.push(d) },
    update: (_r: unknown, p: Record<string, unknown>) => { estado.escrito.push(p) },
  }),
}))
// La misma lista en cada render, como el hook real.
const recargar = async () => {}
vi.mock('../../../hooks/sigp/useLicitaciones', () => ({
  useLicitaciones: () => ({ licitaciones: estado.licitaciones, cargada: true, recargar }),
}))

const NTC = 'CO1.NTC.9000001'
const enDuda = {
  id: 'doc1', numero_proceso: 'PROC-1', id_secop: NTC, origen: 'secop_ii',
  estado_fuente: 'borrador', estado: 'detectada', objeto: 'Mantenimiento eléctrico',
  url_proceso: `https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=${NTC}`,
  cronograma: { publicacion: null }, entidad: { nombre: 'Entidad' },
}
// Sin enlace directo (el de arriba lo sería): se deja el de ingreso.
enDuda.url_proceso = 'https://community.secop.gov.co/STS/Users/Login/Index'

const lote = (extra: Record<string, unknown> = {}) => ({
  type: 'NEG_SABUESO_LOTE_V1', turno_id: 't1', ok: true, motivo: null,
  procesos: [{
    id_secop: NTC, referencia: 'PROC-1', referencia_sin_fase: 'PROC-1', entidad: 'Entidad',
    descripcion: 'Mantenimiento eléctrico', fase: 'Presentación de oferta', estado: 'Publicado',
    cuantia_cop: 90_000_000, palabra_origen: 'mantenimiento',
  }],
  avisos: [], cobertura: [], ...extra,
})

const enviados: Record<string, unknown>[] = []
const oir = (e: MessageEvent) => { enviados.push(e.data) }
const acuses = () => enviados.filter(m => m?.type === 'NEG_SABUESO_ACUSE_V1')
const pausa = () => act(() => new Promise<void>(r => setTimeout(r, 20)))

async function recibir(datos: unknown) {
  render(<MemoryRouter><PuertaBuscador /></MemoryRouter>)
  await act(async () => {
    window.dispatchEvent(new MessageEvent('message', {
      data: datos, origin: window.location.origin, source: window,
    }))
  })
  await pausa()
}

beforeEach(() => {
  estado.licitaciones = [{ ...enDuda }]
  estado.escrito.length = 0
  enviados.length = 0
  window.addEventListener('message', oir)
})
afterEach(() => { cleanup(); window.removeEventListener('message', oir) })

describe('modo prueba (Confirmar bloqueado)', () => {
  it('no escribe nada, ni manda el acuse; dice qué se marcaría', async () => {
    await recibir(lote())
    expect(screen.getByText('Modo prueba: nada se guarda')).toBeTruthy()
    expect(screen.getByText(/Se marcaría publicado/).textContent).toContain('PROC-1')
    expect(screen.queryByRole('button', { name: 'Cerrar el turno' })).toBeNull()
    expect((screen.getByRole('button', { name: /Confirmar y crear/ }) as HTMLButtonElement)
      .disabled).toBe(true)
    expect(estado.escrito).toEqual([])
    expect(acuses()).toEqual([])
  })
})

describe('lo que se dice del turno', () => {
  it('el captcha y el hueco se dicen', async () => {
    await recibir(lote({
      ok: false, motivo: 'captcha',
      avisos: [{ codigo: 'hueco', palabra: 'mantenimiento', motivo: 'tope' }],
    }))
    expect(screen.getByText(/SECOP pidió un captcha/)).toBeTruthy()
    expect(screen.getByText(/mantenimiento: faltó ver/)).toBeTruthy()
  })
})
