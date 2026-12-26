// Pantalla de Ingrid (Verificación de contratistas) — fix del 08-nov.
//
// El bug: la fila se armaba con `{ proyecto_id: d.id, ...d.data() }` y los docs
// NUEVOS (`{pid}__{cid}`) traen su propio campo `proyecto_id` (= id del PROYECTO),
// que pisaba el id del documento: "Al día" escribía en el doc VIEJO `{pid}` (la
// regla lo permitía) y no autorizaba nada — la regla de liquidación lee el nuevo.
//
// Aquí: Firestore va mockeado (la regla A4 se prueba aparte en el emulador:
// verificacionesMigradasFirestoreRules.test.ts). Se verifica que
//   · con docs viejos y nuevos mezclados la lista muestra SOLO los nuevos vivos;
//   · marcar escribe en `{pid}__{cid}` (jamás en `{pid}`);
//   · cada fila muestra el contratista y la clave de fila es el docId.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

type Fila = { id: string; data: Record<string, unknown> }
const estado = vi.hoisted(() => ({ rol: 'sst', servidor: undefined as Record<string, unknown> | undefined, filas: [] as Fila[], escrituras: [] as { path: string; payload: any }[], toasts: [] as string[] }))

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => ({ __col: path }),
  getDocs: async (ref: { __col: string }) => ({
    docs: ref.__col === 'verificaciones_sst'
      ? estado.filas.map(f => ({ id: f.id, data: () => f.data }))
      : [],
  }),
  getCountFromServer: async () => ({ data: () => ({ count: 3 }) }),
  query: (ref: unknown) => ref,
  where: () => ({}),
  doc: (_db: unknown, col: string, id: string) => ({ path: `${col}/${id}` }),
  updateDoc: async (ref: { path: string }, payload: unknown) => { estado.escrituras.push({ path: ref.path, payload }) },
  arrayUnion: (...x: unknown[]) => ({ __union: x }),
  deleteField: () => '__borrar__',
  runTransaction: async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) => fn({
    get: async (ref: { path: string }) => ({ data: () => estado.servidor ?? estado.filas.find(f => ref.path.endsWith('/' + f.id))?.data }),
    update: (ref: { path: string }, payload: unknown) => { estado.escrituras.push({ path: ref.path, payload }) },
  }),
  Timestamp: { now: () => ({ toDate: () => new Date('2026-11-08T12:00:00Z') }) },
}))
vi.mock('../firebase/config', () => ({ db: {}, auth: { currentUser: null } }))
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'sofia', rol: estado.rol } }) }))
vi.mock('../components/shared/Toast', () => ({ toast: (m: string) => { estado.toasts.push(m) } }))

import VerificacionContratistas from './VerificacionContratistas'
import { observacionParaContratista, TEXTO_GENERICO_CONTRATISTA } from '../types/sigp/verificacionSst'

const base = (extra: Record<string, unknown>) => ({
  consecutivo: 'PRY-2026-009', nombre_sitio: 'BECERRILL IV', codigo_sitio_cliente: 'X1',
  cliente_nombre: 'Cliente', estado: 'facturado', obra_id: 'pry_p1',
  ...extra,
})

/** Estado real de prod tras la migración del 31-oct: cada proyecto tiene su doc
 *  VIEJO (`{pid}`, con `migrada_a`) y el NUEVO (`{pid}__{cid}`) — ambos con el
 *  campo `proyecto_id` = id del proyecto. Más un contratista huérfano (activa: false). */
const docsMezclados = (): Fila[] => [
  { id: 'p1', data: base({ proyecto_id: 'p1', contratista_id: 'c1', contratista_nombre: 'David Bernal', migrada_a: ['p1__c1'] }) },
  { id: 'p1__c1', data: base({ proyecto_id: 'p1', contratista_id: 'c1', contratista_nombre: 'David Bernal', migrada_desde: 'p1', activa: true }) },
  { id: 'p1__c2', data: base({ proyecto_id: 'p1', contratista_id: 'c2', contratista_nombre: 'Huérfano SAS', activa: false }) },
  { id: 'p2', data: base({ proyecto_id: 'p2', consecutivo: 'PRY-2026-010', contratista_id: 'c9', contratista_nombre: 'Jersson Montes', migrada_a: ['p2__c9'] }) },
  { id: 'p2__c9', data: base({ proyecto_id: 'p2', consecutivo: 'PRY-2026-010', contratista_id: 'c9', contratista_nombre: 'Jersson Montes', migrada_desde: 'p2', activa: true }) },
]

const renderizar = async () => {
  const r = render(<MemoryRouter><VerificacionContratistas /></MemoryRouter>)
  await waitFor(() => expect(document.querySelector('tr[data-doc-id]')).not.toBeNull())
  return r
}
const filas = () => [...document.querySelectorAll('tr[data-doc-id]')] as HTMLElement[]
/** "✔ Al día" abre la caja opcional; se confirma sin escribir nada. */
const marcarAlDia = (fila: HTMLElement) => {
  fireEvent.click(within(fila).getByText(/Al día/))
  fireEvent.click(screen.getByText('Marcar al día'))
}
const cajaContratista = () => screen.getByLabelText(/Observación para el contratista/)

describe('Verificación de contratistas — docs viejos y nuevos mezclados', () => {
  beforeEach(() => {
    estado.filas = docsMezclados()
    estado.escrituras = []
    estado.toasts = []
  })

  it('la lista muestra SOLO los docs nuevos vivos (sin legacy `migrada_a`, sin `activa: false`)', async () => {
    await renderizar()
    expect(filas().map(f => f.getAttribute('data-doc-id'))).toEqual(['p1__c1', 'p2__c9'])
    expect(screen.queryByText('Huérfano SAS')).toBeNull()
    expect(screen.getByText(/En cola \(2\)/)).toBeInTheDocument()
  })

  it('cada fila muestra el contratista del doc', async () => {
    await renderizar()
    const [f1, f2] = filas()
    expect(within(f1).getByText('David Bernal')).toBeInTheDocument()
    expect(within(f2).getByText('Jersson Montes')).toBeInTheDocument()
  })

  it('"Al día" escribe en {pid}__{cid} — jamás en el doc viejo {pid}', async () => {
    await renderizar()
    const fila = filas().find(f => f.getAttribute('data-doc-id') === 'p1__c1')!
    marcarAlDia(fila)
    await waitFor(() => expect(estado.escrituras.length).toBe(1))
    expect(estado.escrituras[0].path).toBe('verificaciones_sst/p1__c1')
    expect(estado.escrituras.some(e => e.path === 'verificaciones_sst/p1')).toBe(false)
    expect(estado.escrituras[0].payload.sst_gate.estado).toBe('al_dia')
    expect(estado.escrituras[0].payload.sst_gate.verificado_por).toBe('sofia')
  })

  it('marcar en el SEGUNDO proyecto escribe en su propio doc por contratista', async () => {
    await renderizar()
    const fila = filas().find(f => f.getAttribute('data-doc-id') === 'p2__c9')!
    marcarAlDia(fila)
    await waitFor(() => expect(estado.escrituras.length).toBe(1))
    expect(estado.escrituras[0].path).toBe('verificaciones_sst/p2__c9')
  })

  it('el aviso ya no promete la liquidación: "Contratista al día en este proyecto"', async () => {
    await renderizar()
    marcarAlDia(filas()[0])
    await waitFor(() => expect(estado.toasts.length).toBeGreaterThan(0))
    expect(estado.toasts[0]).toBe('Contratista al día en este proyecto')
    expect(estado.toasts.join(' ')).not.toMatch(/liquidaci[oó]n habilitada/i)
  })

  it('un doc SIN campo proyecto_id propio igual escribe en su docId', async () => {
    estado.filas = [{ id: 'p5__c5', data: base({ contratista_id: 'c5', contratista_nombre: 'Sin Campo', activa: true }) }]
    await renderizar()
    marcarAlDia(filas()[0])
    await waitFor(() => expect(estado.escrituras.length).toBe(1))
    expect(estado.escrituras[0].path).toBe('verificaciones_sst/p5__c5')
  })
})

describe('Observación para el contratista', () => {
  beforeEach(() => {
    estado.rol = 'sst'
    estado.servidor = undefined
    estado.filas = docsMezclados()
    estado.escrituras = []
    estado.toasts = []
  })

  it('con novedad exige las dos cajas, con el aviso visible, y las guarda por separado', async () => {
    await renderizar()
    fireEvent.click(within(filas()[0]).getByText(/Con novedad/))
    expect(screen.getByText(/No incluyas datos de salud ni datos personales/)).toBeInTheDocument()
    const interna = screen.getByPlaceholderText(/faltan permisos/)
    fireEvent.change(interna, { target: { value: 'INTERNA' } })
    fireEvent.click(screen.getByText(/Registrar novedad/))
    expect(estado.escrituras.length).toBe(0)
    expect((cajaContratista() as HTMLTextAreaElement).maxLength).toBe(500)
    fireEvent.change(cajaContratista(), { target: { value: '  Faltan permisos  ' } })
    fireEvent.click(screen.getByText(/Registrar novedad/))
    await waitFor(() => expect(estado.escrituras.length).toBe(1))
    const p = estado.escrituras[0].payload
    expect(p.sst_gate.observacion).toBe('INTERNA')
    expect(p.observacion_contratista).toBe('Faltan permisos')
    expect(p.observacion_contratista).not.toContain('INTERNA')
  })

  it('al día sin texto BORRA la nota anterior; con texto la guarda', async () => {
    await renderizar()
    marcarAlDia(filas()[0])
    await waitFor(() => expect(estado.escrituras.length).toBe(1))
    expect(estado.escrituras[0].payload.observacion_contratista).toBe('__borrar__')

    fireEvent.click(within(filas()[1]).getByText(/Al día/))
    fireEvent.change(cajaContratista(), { target: { value: 'Todo en orden' } })
    fireEvent.click(screen.getByText('Marcar al día'))
    await waitFor(() => expect(estado.escrituras.length).toBe(2))
    expect(estado.escrituras[1].payload.observacion_contratista).toBe('Todo en orden')
  })

  it('no repone la nota si el estado cambió mientras se escribía', async () => {
    estado.filas = [{ id: 'p1__c1', data: base({ contratista_id: 'c1', activa: true,
      sst_gate: { estado: 'con_novedad' }, observacion_contratista: 'Faltan permisos' }) }]
    await renderizar()
    fireEvent.click(within(filas()[0]).getByText(/Nota al contratista/))
    estado.servidor = { sst_gate: { estado: 'al_dia' } }
    fireEvent.click(screen.getByText('Guardar nota'))
    await waitFor(() => expect(estado.toasts.length).toBeGreaterThan(0))
    expect(estado.toasts[0]).toMatch(/El estado cambió/)
    expect(estado.escrituras.length).toBe(0)
  })

  it('admin solo corrige la nota: no toca el gate ni el historial', async () => {
    estado.rol = 'admin'
    estado.filas = [{ id: 'p1__c1', data: base({ contratista_id: 'c1', activa: true,
      sst_gate: { estado: 'con_novedad', observacion: 'INTERNA' }, observacion_contratista: 'Vieja' }) }]
    await renderizar()
    expect(within(filas()[0]).queryByText(/Al día/)).toBeNull()
    expect(within(filas()[0]).getByText(/Contratista lee: Vieja/)).toBeInTheDocument()
    fireEvent.click(within(filas()[0]).getByText(/Nota al contratista/))
    fireEvent.change(cajaContratista(), { target: { value: 'Nueva' } })
    fireEvent.click(screen.getByText('Guardar nota'))
    await waitFor(() => expect(estado.escrituras.length).toBe(1))
    expect(Object.keys(estado.escrituras[0].payload).sort()).toEqual(['fecha_actualizacion', 'observacion_contratista'])
    expect(estado.escrituras[0].payload.observacion_contratista).toBe('Nueva')
  })
})

describe('observacionParaContratista', () => {
  const gate = (e: string) => ({ estado: e, observacion: 'INTERNA' }) as never
  it('nunca devuelve la observación interna', () => {
    expect(observacionParaContratista({ sst_gate: gate('con_novedad') })).toBe(TEXTO_GENERICO_CONTRATISTA)
    expect(observacionParaContratista({ sst_gate: gate('con_novedad'), observacion_contratista: 'Visible' })).toBe('Visible')
    expect(observacionParaContratista({ sst_gate: gate('al_dia') })).toBeNull()
    expect(observacionParaContratista({ sst_gate: gate('pendiente'), observacion_contratista: 'vieja' })).toBeNull()
    expect(observacionParaContratista({})).toBeNull()
  })
})
