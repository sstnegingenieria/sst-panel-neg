// @vitest-environment jsdom
// El oyente del turno: cuándo existe, cuándo acusa y qué no repite.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import EntregaSabueso from '../EntregaSabueso'

const estado = vi.hoisted(() => ({
  encendido: true,
  rol: 'operacion_comercial',
  ok: true,
  pedirFichas: false,
  radarHasta: null as string | null,
  turnos: [] as string[],
  fichas: [] as unknown[],
}))

vi.mock('../../../../utils/sigp/puertaLote', async original => ({
  ...await original<typeof import('../../../../utils/sigp/puertaLote')>(),
  get EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO() { return estado.encendido },
}))
vi.mock('../../../../firebase/config', () => ({ db: {}, auth: {} }))
vi.mock('../../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'u1', nombre: 'Persona', rol: estado.rol } }),
}))
vi.mock('../../../../utils/sigp/entregaSabueso', () => ({
  hastaDondeVioElRadar: async () => estado.radarHasta,
  guardarEntrega: async (
    _db: unknown, lote: { turno_id: string }, _actor: unknown,
    leerFichas: (t: string, ids: string[]) => Promise<unknown>,
  ) => {
    estado.turnos.push(lote.turno_id)
    if (estado.pedirFichas) estado.fichas.push(await leerFichas(lote.turno_id, ['CO1.NTC.1']))
    return { ok: estado.ok, aviso: estado.ok ? null : 'sin_guardar' }
  },
}))

const enviados: Record<string, unknown>[] = []
const oir = (e: MessageEvent) => { enviados.push(e.data) }
const tipo = (t: string) => enviados.filter(m => m?.type === t)
const pausa = () => act(() => new Promise<void>(r => setTimeout(r, 25)))
const llega = async (data: unknown, origin = window.location.origin) => {
  await act(async () => {
    window.dispatchEvent(new MessageEvent('message', { data, origin, source: window }))
  })
  await pausa()
}
const lote = { type: 'NEG_SABUESO_LOTE_V1', turno_id: 't1', procesos: [{}, {}] }

beforeEach(() => {
  Object.assign(estado, {
    encendido: true, rol: 'operacion_comercial', ok: true, pedirFichas: false, radarHasta: null,
  })
  estado.turnos.length = 0
  estado.fichas.length = 0
  enviados.length = 0
  window.addEventListener('message', oir)
})
afterEach(() => { cleanup(); window.removeEventListener('message', oir) })

describe('EntregaSabueso', () => {
  it('apagado o sin rol no escucha ni avisa nada', async () => {
    estado.encendido = false
    render(<EntregaSabueso />)
    await llega(lote)
    cleanup()
    estado.encendido = true
    estado.rol = 'sst'
    render(<EntregaSabueso />)
    await llega(lote)
    expect(estado.turnos).toEqual([])
    expect(enviados.filter(m => m?.type !== 'NEG_SABUESO_LOTE_V1')).toEqual([])
  })

  it('avisa que escucha, guarda una vez y acusa; la segunda entrega solo repite el acuse',
    async () => {
      render(<EntregaSabueso />)
      await pausa()
      expect(tipo('NEG_SABUESO_PANEL_LISTO_V1'))
        .toEqual([{ type: 'NEG_SABUESO_PANEL_LISTO_V1', automatico: true }])
      await llega(lote)
      await llega(lote)
      expect(estado.turnos).toEqual(['t1'])
      expect(tipo('NEG_SABUESO_ACUSE_V1')).toEqual(Array(2).fill(
        { type: 'NEG_SABUESO_ACUSE_V1', turno_id: 't1', leidos: 2, aviso: null }))
    })

  it('si no se pudo guardar no acusa, lo dice, y la siguiente entrega reintenta', async () => {
    estado.ok = false
    render(<EntregaSabueso />)
    await llega(lote)
    expect(tipo('NEG_SABUESO_ACUSE_V1')).toEqual([])
    expect(tipo('NEG_SABUESO_GUARDADO_V1').map(m => m.estado))
      .toEqual(['guardando', 'sin_guardar'])
    await llega(lote)
    expect(estado.turnos).toEqual(['t1', 't1'])
  })

  it('pide las fichas y entrega lo que contesta la extensión, captcha incluido', async () => {
    estado.pedirFichas = true
    render(<EntregaSabueso />)
    await llega(lote)
    expect(tipo('NEG_SABUESO_PEDIR_FICHAS_V1')).toHaveLength(1)
    await llega({
      type: 'NEG_SABUESO_FICHAS_V1', turno_id: 't1', motivo: 'captcha',
      fichas: [{ id_secop: 'CO1.NTC.1', adjudicado: true }],
    })
    expect(estado.fichas).toMatchObject([
      { motivo: 'captcha', fichas: { 'CO1.NTC.1': { adjudicado: true } } },
    ])
    expect(tipo('NEG_SABUESO_ACUSE_V1')).toHaveLength(1)
  })

  it('dice hasta dónde vio el radar antes de avisar que escucha', async () => {
    estado.radarHasta = '2026-12-23T00:00:00-05:00'
    render(<EntregaSabueso />)
    await pausa()
    expect(enviados.map(m => m.type))
      .toEqual(['NEG_SABUESO_CONFIG_V1', 'NEG_SABUESO_PANEL_LISTO_V1'])
    expect(enviados[0].cubrir_desde_iso).toBe('2026-12-23T00:00:00-05:00')
  })

  it('no atiende mensajes de otro origen', async () => {
    render(<EntregaSabueso />)
    await llega(lote, 'https://otro.example')
    expect(estado.turnos).toEqual([])
  })
})
