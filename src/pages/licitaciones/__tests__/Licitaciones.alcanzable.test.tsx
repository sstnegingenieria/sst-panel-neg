// @vitest-environment jsdom
// La bandeja renderizada: qué se ve según quién mira.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Licitaciones from '../Licitaciones'

const estado = vi.hoisted(() => ({
  rol: 'operacion_comercial',
  licitaciones: [] as unknown[],
  escrito: [] as Record<string, unknown>[],
}))

vi.mock('../../../firebase/config', () => ({ db: {}, auth: {} }))
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'u1', nombre: 'Persona', rol: estado.rol } }),
}))
vi.mock('firebase/firestore', async (original) => ({
  ...await original<typeof import('firebase/firestore')>(),
  doc: () => ({}),
  writeBatch: () => ({
    update: (_r: unknown, p: Record<string, unknown>) => { estado.escrito.push(p) },
    commit: async () => {},
  }),
}))
vi.mock('../../../hooks/sigp/useLicitaciones', () => ({
  useLicitaciones: () => ({
    licitaciones: estado.licitaciones, cargando: false, cargada: true,
    error: null, recargar: async () => {},
  }),
  useConfigLicitaciones: () => ({
    capacidad: 5, horasUtilesDia: 4, fechaEntrega: '2020-01-01',
  }),
  useRadarNacieronVencidas: () => null,
}))
vi.mock('../../../utils/sigp/tareas', () => ({ listarAsignables: async () => [] }))

const enDias = (n: number) => {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return { toDate: () => d, toMillis: () => d.getTime() }
}

const proceso = (id: string, cierre: number | null, modalidad = 'minima_cuantia') => ({
  id, consecutivo: '', numero_proceso: id, id_secop: id, origen: 'secop_ii',
  url_proceso: '', entidad: { nombre: 'Entidad', nit: '', orden: '', departamento: '', ciudad: '' },
  objeto: 'Mantenimiento', categoria_unspsc: null, modalidad,
  presupuesto_oficial: 50_000_000, lotes: 1,
  cronograma: {
    publicacion: null, manifestacion: null, sorteo: null, adjudicacion: null,
    cierre: cierre === null ? null : enDias(cierre),
  },
  semaforo: 'verde', semaforo_motivos: [], override_manual: null,
  estado: 'detectada', motivo_descarte: null, migrado: false, manifestaciones: null,
  capacidad_manual: null, creado_en: enDias(-20),
  radar: {
    senal: 'texto_coincide', terminos: [], vocabulario_version: 'v1', corrida: 'c',
    fase: null, fases_previas: [], portafolio: null, origen_fecha: 'publicacion',
  },
})

const montar = (ruta = '/licitaciones') => render(
  <MemoryRouter initialEntries={[ruta]}><Licitaciones /></MemoryRouter>,
)

beforeEach(() => {
  estado.rol = 'operacion_comercial'
  estado.escrito = []
  estado.licitaciones = [
    proceso('VIVO', 20), proceso('SINFECHA', null), proceso('VENCIDO', -3),
    proceso('MENOR', 20, 'menor_cuantia'),
  ]
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('bandeja: solo lo alcanzable', () => {
  it('el proyecto de pliego y el borrador salen con su marca y sin plazo', async () => {
    estado.licitaciones = [
      // A dos días de la fecha provisional: no puede leerse «quedan N días».
      { ...proceso('PLIEGO', 2), fase_actual: 'Presentación de observaciones' },
      // Fecha provisional pasada hace un mes: sigue en el Radar.
      { ...proceso('PLIEGOVIEJO', -30), fase_actual: 'Presentación de observaciones' },
      { ...proceso('BORRADOR', 30), estado_fuente: 'borrador' },
    ]
    montar()
    await waitFor(() => expect(screen.getByText('PLIEGO')).toBeTruthy())
    expect(screen.getByText('PLIEGOVIEJO')).toBeTruthy()
    expect(screen.getAllByText('Proyecto de pliego: aún no recibe ofertas')).toHaveLength(2)
    expect(screen.getByText('Aún en borrador: no recibe ofertas')).toBeTruthy()
    expect(screen.getAllByText(/^Cierre provisional/)).toHaveLength(3)
    expect(screen.getByText('Verificar en SECOP si continúa')).toBeTruthy()
    expect(screen.queryByText(/^Cierra /)).toBeNull()
    expect(screen.queryByText(/Plazo apretado|Justo al filo|El plazo ya pasó/)).toBeNull()
  })

  it('con Activas vacía abre en Radar, sin lo vencido y con las marcas', async () => {
    montar()
    await waitFor(() => expect(screen.getByText('VIVO')).toBeTruthy())
    expect(screen.queryByText('VENCIDO')).toBeNull()
    expect(screen.getByRole('button', { name: /^Radar\s*3$/ })).toBeTruthy()
    expect(screen.getByText('Sin fecha: verificar en SECOP')).toBeTruthy()
    expect(screen.getByText('Verifica en SECOP si todavía se puede manifestar interés')).toBeTruthy()
  })

  it('el comercial no ve «Se vencieron», ni por enlace directo', async () => {
    montar('/licitaciones?seccion=vencidas')
    await waitFor(() => expect(screen.getByText('VIVO')).toBeTruthy())
    expect(screen.queryByText(/Se vencieron/)).toBeNull()
    expect(screen.queryByText('VENCIDO')).toBeNull()
  })

  it('gerencia llega por el enlace y ve la lista', async () => {
    estado.rol = 'gerencia_general'
    montar()
    fireEvent.click(await screen.findByRole('button', { name: /Se vencieron: 1 desde la entrega/ }))
    expect(screen.getByText('VENCIDO')).toBeTruthy()
    expect(screen.getByText('Se vencieron esperando')).toBeTruthy()
    expect(screen.queryByText('VIVO')).toBeNull()
  })

  it('una fecha de manifestación ya pasada pide confirmar antes de escribir', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false)
    montar()
    const campo = await screen.findByLabelText('Fecha límite')
    fireEvent.change(campo, { target: { value: '2020-01-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(confirmar).toHaveBeenCalled()
    expect(estado.escrito).toHaveLength(0)
  })
})
