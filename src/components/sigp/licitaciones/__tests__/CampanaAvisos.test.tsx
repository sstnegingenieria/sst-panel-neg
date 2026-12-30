/**
 * LA CAMPANA — tests de la superficie donde la obligación de cierre se LEE.
 *
 * El punto 6 dice que sin la campana el aviso se escribe y nadie lo puede ver,
 * así que estos tests fijan lo que hace que se VEA:
 *  · el badge con los no leídos y el gate por rol en el Header,
 *  · que un fallo de lectura se muestre como fallo (no como bandeja vacía),
 *  · que abrir un aviso lleve al proceso incluso si marcar leído falla,
 *  · y que la campana diga, en la propia UI, que leer no apaga el plazo.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const navegar = vi.fn()
vi.mock('react-router-dom', () => ({ useNavigate: () => navegar }))

type Aviso = {
  id: string; tipo: string; titulo: string; mensaje: string; leido: boolean
  fecha_iso: string | null; leido_en_iso: string | null; ruta: string | null
  licitacion_id: string | null; nivel: 'T3' | 'T1' | 'T0' | null
  dias_habiles_utiles: number | null; es_cierre: boolean
  items: Record<string, unknown>[]
}

const marcarLeido = vi.fn(async () => undefined)
const marcarTodosLeidos = vi.fn(async () => undefined)
const estado = {
  avisos: [] as Aviso[],
  sinLeer: 0,
  cargando: false,
  error: false,
  marcarLeido,
  marcarTodosLeidos,
}
const rolEnSesion = { rol: 'gerencia_general' as string | undefined }

vi.mock('../../../../hooks/sigp/useAvisosCierre', () => ({
  useAvisosCierre: () => estado,
  veCampanaAvisos: (rol: string | undefined) =>
    ['gerencia_general', 'gerencia_administrativa', 'admin'].includes(rol ?? ''),
}))
vi.mock('../../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'u1', nombre: 'Gina Gerente', rol: rolEnSesion.rol },
    logout: vi.fn(),
    cerrandoSesion: false,
  }),
}))

import CampanaAvisos from '../CampanaAvisos'
import Header from '../../../Header'

const aviso = (p: Partial<Aviso> = {}): Aviso => ({
  id: 'a1',
  tipo: 'licitacion_cierre',
  titulo: 'Cierra en 3 días hábiles',
  mensaje: 'CATAM — manifestar o descartar',
  leido: false,
  fecha_iso: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  leido_en_iso: null,
  ruta: '/licitaciones/lic1',
  licitacion_id: 'lic1',
  nivel: 'T3',
  dias_habiles_utiles: 3,
  es_cierre: true,
  items: [],
  ...p,
})

const abrirCampana = () => fireEvent.click(screen.getByRole('button', { name: /avisos/i }))

beforeEach(() => {
  navegar.mockClear()
  marcarLeido.mockClear()
  marcarTodosLeidos.mockClear()
  estado.avisos = []
  estado.sinLeer = 0
  estado.cargando = false
  estado.error = false
  rolEnSesion.rol = 'gerencia_general'
})

describe('CampanaAvisos — el badge', () => {
  it('sin avisos sin leer no muestra número', () => {
    render(<CampanaAvisos />)
    expect(screen.getByRole('button', { name: 'Avisos' })).toBeInTheDocument()
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })

  it('muestra el conteo y lo dice también en el nombre accesible', () => {
    estado.sinLeer = 2
    render(<CampanaAvisos />)
    expect(screen.getByRole('button', { name: 'Avisos: 2 sin leer' })).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
  })

  it('tope en 99+ para no romper el botón', () => {
    estado.sinLeer = 135
    render(<CampanaAvisos />)
    expect(screen.getByText('99+')).toBeInTheDocument()
  })
})

describe('CampanaAvisos — la bandeja', () => {
  it('lista los avisos con su chip de nivel', () => {
    estado.avisos = [
      aviso({ id: 'x1', nivel: 'T3' }),
      aviso({ id: 'x2', nivel: 'T1', titulo: 'Último día hábil' }),
      aviso({ id: 'x3', nivel: 'T0', titulo: 'Cerró sin movimiento' }),
    ]
    estado.sinLeer = 3
    render(<CampanaAvisos />)
    abrirCampana()
    expect(screen.getByText('3 días hábiles')).toBeInTheDocument()
    expect(screen.getByText('último día hábil')).toBeInTheDocument()
    expect(screen.getByText('cerró sin movimiento')).toBeInTheDocument()
    expect(screen.getByText('Último día hábil')).toBeInTheDocument()
  })

  it('bandeja vacía lo dice sin alarmar', () => {
    render(<CampanaAvisos />)
    abrirCampana()
    expect(screen.getByText(/Sin avisos/)).toBeInTheDocument()
  })

  it('mientras carga no afirma que no hay avisos', () => {
    estado.cargando = true
    render(<CampanaAvisos />)
    abrirCampana()
    expect(screen.getByText(/Cargando avisos/)).toBeInTheDocument()
    expect(screen.queryByText(/Sin avisos/)).not.toBeInTheDocument()
  })

  it('un fallo de lectura se muestra como fallo del canal, NO como bandeja vacía', () => {
    estado.error = true
    render(<CampanaAvisos />)
    expect(screen.getByLabelText('no se pudieron cargar los avisos')).toBeInTheDocument()
    abrirCampana()
    expect(screen.getByText(/problema del canal/)).toBeInTheDocument()
    expect(screen.queryByText(/Sin avisos/)).not.toBeInTheDocument()
  })

  it('dice en la propia UI que leer no cierra el plazo', () => {
    estado.avisos = [aviso()]
    render(<CampanaAvisos />)
    abrirCampana()
    expect(screen.getByText(/no cierra el plazo/)).toBeInTheDocument()
    expect(screen.getByText(/descartar con motivo/)).toBeInTheDocument()
  })

  it('«marcar todos leídos» solo aparece si hay algo sin leer', () => {
    estado.avisos = [aviso({ leido: true })]
    estado.sinLeer = 0
    const { unmount } = render(<CampanaAvisos />)
    abrirCampana()
    expect(screen.queryByText('Marcar todos leídos')).not.toBeInTheDocument()
    unmount()

    estado.sinLeer = 1
    estado.avisos = [aviso({ leido: false })]
    render(<CampanaAvisos />)
    abrirCampana()
    fireEvent.click(screen.getByText('Marcar todos leídos'))
    expect(marcarTodosLeidos).toHaveBeenCalledTimes(1)
  })

  it('cierra con Escape', () => {
    estado.avisos = [aviso()]
    render(<CampanaAvisos />)
    abrirCampana()
    expect(screen.getByText(/CATAM/)).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText(/CATAM/)).not.toBeInTheDocument()
  })
})

describe('CampanaAvisos — abrir un aviso', () => {
  it('marca leído y lleva al proceso', async () => {
    estado.avisos = [aviso({ ruta: '/licitaciones/lic9' })]
    estado.sinLeer = 1
    render(<CampanaAvisos />)
    abrirCampana()
    fireEvent.click(screen.getByText('Cierra en 3 días hábiles'))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/licitaciones/lic9'))
    expect(marcarLeido).toHaveBeenCalledWith('a1')
  })

  it('si marcar leído falla, la navegación NO se bloquea', async () => {
    marcarLeido.mockRejectedValueOnce(new Error('offline'))
    estado.avisos = [aviso({ ruta: '/licitaciones/lic9' })]
    render(<CampanaAvisos />)
    abrirCampana()
    fireEvent.click(screen.getByText('Cierra en 3 días hábiles'))
    await waitFor(() => expect(navegar).toHaveBeenCalledWith('/licitaciones/lic9'))
  })

  it('un aviso sin ruta no navega, pero TAMPOCO se oculta', () => {
    estado.avisos = [aviso({ ruta: null, titulo: 'Aviso sin destino' })]
    render(<CampanaAvisos />)
    abrirCampana()
    const fila = screen.getByText('Aviso sin destino').closest('button')
    expect(fila).toBeDisabled()
    fireEvent.click(screen.getByText('Aviso sin destino'))
    expect(navegar).not.toHaveBeenCalled()
  })
})

describe('Header — el gate por rol', () => {
  it('los roles destinatarios ven la campana', () => {
    for (const rol of ['gerencia_general', 'gerencia_administrativa', 'admin']) {
      rolEnSesion.rol = rol
      const { unmount } = render(<Header onToggleSidebar={() => {}} sidebarCollapsed={false} />)
      expect(screen.getByRole('button', { name: /avisos/i })).toBeInTheDocument()
      unmount()
    }
  })

  it('los demás roles no la ven — y el hook no abre listener para ellos', () => {
    for (const rol of ['sst', 'tecnico', 'operacion_comercial', undefined]) {
      rolEnSesion.rol = rol
      const { unmount } = render(<Header onToggleSidebar={() => {}} sidebarCollapsed={false} />)
      expect(screen.queryByRole('button', { name: /avisos/i })).not.toBeInTheDocument()
      // El botón de salir sigue ahí: el Header no se rompe sin campana.
      expect(screen.getByText('Salir')).toBeInTheDocument()
      unmount()
    }
  })
})

describe('CampanaAvisos — marca NEG', () => {
  it('cero azul: la paleta es verde, lima y semánticos', () => {
    const fuente = readFileSync(
      join(process.cwd(), 'src/components/sigp/licitaciones/CampanaAvisos.tsx'),
      'utf8',
    )
    for (const prohibido of ['blue-', 'sky-', 'cyan-', 'indigo-', 'violet-', 'backdrop-blur']) {
      expect(fuente).not.toContain(prohibido)
    }
    // Y sí usa la escala de marca.
    expect(fuente).toContain('bg-brand-600')
    expect(fuente).toContain('text-brand-700')
  })
})

describe('CampanaAvisos — el resumen del día', () => {
  const item = (p: Record<string, unknown>) => ({
    licitacion_id: 'l1', grupo: 'cierra_manana', fecha: '2026-12-30', dias_habiles: 1,
    rotulo: 'SAMC-001', entidad: 'ALCALDÍA X', objeto: 'Redes', ruta: '/licitaciones/l1',
    nota: '', ...p,
  })
  const resumen = () => aviso({
    tipo: 'licitacion_resumen', titulo: 'Hoy: 1 por manifestar, 1 cierra mañana',
    ruta: '/licitaciones', nivel: null, es_cierre: false,
    items: [
      item({ licitacion_id: 'l2', grupo: 'manifestar', rotulo: 'SAMC-002', ruta: '/licitaciones/l2' }),
      item({}),
      item({ licitacion_id: 'l3', grupo: 'vencio', rotulo: 'SAMC-003', ruta: '/licitaciones/l3' }),
    ],
  })

  it('al tocarlo se despliega la lista, por urgencia, sin salir de la pantalla', () => {
    estado.avisos = [resumen()]
    estado.sinLeer = 1
    render(<CampanaAvisos />)
    abrirCampana()
    fireEvent.click(screen.getByText('Hoy: 1 por manifestar, 1 cierra mañana'))
    return Promise.resolve().then(() => Promise.resolve()).then(() => {
      expect(navegar).not.toHaveBeenCalled()
      expect(screen.getByText('Por manifestar (1)')).toBeTruthy()
      expect(screen.getByText('Cierran mañana (1)')).toBeTruthy()
      expect(screen.getByText(/Vencieron sin que nadie los moviera \(1\)/)).toBeTruthy()
      fireEvent.click(screen.getByText('SAMC-003'))
      expect(navegar).toHaveBeenCalledWith('/licitaciones/l3')
    })
  })
})

