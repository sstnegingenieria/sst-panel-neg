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
  useSaludRadar: () => null,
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
  it('el proyecto de pliego sale con su marca y sin plazo', async () => {
    estado.licitaciones = [
      // A dos días de la fecha provisional: no puede leerse «quedan N días».
      { ...proceso('PLIEGO', 2), fase_actual: 'Presentación de observaciones' },
      // Fecha provisional pasada hace un mes: sigue en el Radar.
      { ...proceso('PLIEGOVIEJO', -30), fase_actual: 'Presentación de observaciones' },
    ]
    montar()
    await waitFor(() => expect(screen.getByText('PLIEGO')).toBeTruthy())
    expect(screen.getByText('PLIEGOVIEJO')).toBeTruthy()
    expect(screen.getAllByText('Proyecto de pliego: aún no recibe ofertas')).toHaveLength(2)
    expect(screen.getAllByText(/^Cierre provisional/)).toHaveLength(2)
    expect(screen.getByText('Verificar en SECOP si continúa')).toBeTruthy()
    expect(screen.queryByText(/^Cierra /)).toBeNull()
    expect(screen.queryByText(/Plazo apretado|Justo al filo|El plazo ya pasó/)).toBeNull()
  })

  const enDuda = (confirmacion_secop?: unknown) => ({
    ...proceso('ENDUDA', 20), estado_fuente: 'borrador',
    url_proceso: 'https://community.secop.gov.co/STS/Users/Login/Index', confirmacion_secop,
  })

  it('por confirmar: sigue en su sitio, con la marca, sus plazos y sin el ingreso', async () => {
    estado.licitaciones = [enDuda()]
    montar()
    await waitFor(() => expect(screen.getByText(/Por confirmar en SECOP/)).toBeTruthy())
    expect(screen.getByRole('button', { name: 'copiar' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ya está publicado' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Aún no aparece' })).toBeTruthy()
    expect(screen.queryByText(/Próximos/)).toBeNull()
    expect(screen.queryByText(/no recibe ofertas|^Cierre provisional/)).toBeNull()
    expect(screen.queryByText('Abrir en SECOP')).toBeNull()
  })

  it('«aún no aparece» baja a Próximos, y al cumplirse el plazo vuelve a preguntar', async () => {
    estado.licitaciones = [enDuda({ respuesta: 'no_aparece', volver_a_preguntar: '2999-01-01' })]
    montar()
    await waitFor(() => expect(screen.getByText(/Próximos: la entidad aún no lo publica/)).toBeTruthy())
    expect(screen.queryByText(/Por confirmar en SECOP/)).toBeNull()
    cleanup()
    estado.licitaciones = [enDuda({ respuesta: 'no_aparece', volver_a_preguntar: '2020-01-01' })]
    montar()
    await waitFor(() => expect(screen.getByText(/Por confirmar en SECOP/)).toBeTruthy())
    expect(screen.queryByText(/Próximos/)).toBeNull()
  })

  it('el código ajeno con objeto de obra sale en su grupo «Por verificar»', async () => {
    const base = proceso('TORRE', 20)
    estado.licitaciones = [{ ...base, radar: { ...base.radar, senal: 'obra_con_codigo_ajeno' } }]
    montar()
    await waitFor(() => expect(screen.getByText('TORRE')).toBeTruthy())
    expect(screen.getByRole('heading', { name: /^Por verificar/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Admitir' })).toBeTruthy()
    expect(screen.queryByText('No hay procesos vigentes sin revisar.')).toBeNull()
  })

  it('lo que supera la capacidad de NEG lleva su marca y va en su grupo', async () => {
    estado.licitaciones = [
      { ...proceso('ENORME', 20), presupuesto_oficial: 318_000_000_000 },
      proceso('NORMAL', 20),
    ]
    montar()
    await waitFor(() => expect(screen.getByText('ENORME')).toBeTruthy())
    expect(screen.getByRole('heading', { name: /^Requieren consorcio/ })).toBeTruthy()
    expect(screen.getAllByText(/requiere consorcio/)).toHaveLength(1)
    // Primero lo que NEG puede sola.
    expect(screen.getByText('NORMAL').compareDocumentPosition(screen.getByText('ENORME')))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('confirmado por una persona: sin marca', async () => {
    estado.licitaciones = [enDuda({ respuesta: 'publicado' })]
    montar()
    await waitFor(() => expect(screen.getByText('ENDUDA')).toBeTruthy())
    expect(screen.queryByText(/Por confirmar en SECOP|Próximos/)).toBeNull()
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

describe('admitir: las fechas que nadie toca no se reescriben', () => {
  const aLas = (n: number, hora: number) => {
    const d = new Date()
    d.setHours(hora, 30, 0, 0)
    d.setDate(d.getDate() + n)
    return { toDate: () => d, toMillis: () => d.getTime() }
  }
  const delRadar = () => {
    const base = proceso('MENOR', 20, 'menor_cuantia')
    return {
      ...base,
      cronograma: { ...base.cronograma, manifestacion: aLas(5, 9), cierre: aLas(20, 15) },
      manifestacion_registro: { por: 'radar', en: enDias(-1), fuente: 'dato_abierto' },
    }
  }
  type Escrito = {
    cronograma?: Record<'manifestacion' | 'cierre', { toMillis: () => number }>
    manifestacion_registro?: { por: string; fuente: string }
    estado?: string
  }
  const admitir = async (cambiarManifestacion?: string) => {
    montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Admitir' }))
    if (cambiarManifestacion !== undefined) {
      const campo = document.querySelectorAll('input[type="date"]')
      const modal = Array.from(campo).find(
        c => c.previousElementSibling?.textContent === 'Límite de manifestación de interés')!
      fireEvent.change(modal, { target: { value: cambiarManifestacion } })
    }
    const botones = screen.getAllByRole('button', { name: 'Admitir' })
    fireEvent.click(botones[botones.length - 1])
    await waitFor(() => expect(estado.escrito).toHaveLength(1))
    return estado.escrito[0] as Escrito
  }

  it('sin tocar las fechas, la hora real del plazo sobrevive', async () => {
    estado.licitaciones = [delRadar()]
    const p = await admitir()
    expect(p.estado).toBe('en_evaluacion')
    // Ni el cronograma ni la procedencia viajan: quedan como estaban.
    expect(p).not.toHaveProperty('cronograma')
    expect(p).not.toHaveProperty('manifestacion_registro')
  })

  it('si cambio el día, la procedencia pasa a «portal» y el cierre conserva su hora', async () => {
    const l = delRadar()
    estado.licitaciones = [l]
    const nuevo = aLas(6, 12).toDate()
    const iso = `${nuevo.getFullYear()}-${String(nuevo.getMonth() + 1).padStart(2, '0')}-${String(nuevo.getDate()).padStart(2, '0')}`
    const p = await admitir(iso)
    expect(p.cronograma?.manifestacion.toMillis()).toBe(new Date(`${iso}T12:00:00`).getTime())
    expect(p.cronograma?.cierre.toMillis()).toBe(l.cronograma.cierre!.toMillis())
    expect(p.manifestacion_registro).toMatchObject({ por: 'u1', fuente: 'portal' })
  })
})
