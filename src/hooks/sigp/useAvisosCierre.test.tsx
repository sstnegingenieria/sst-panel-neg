/**
 * LA BANDEJA DE LA OBLIGACIÓN DE CIERRE — tests del hook de la campana.
 *
 * Vive como HERMANO del hook (no en `__tests__/`): esa carpeta está excluida
 * del `npm test` por defecto — reservada a los tests que exigen emulador.
 *
 * Lo que estos tests FIJAN, más allá de que el hook "funcione":
 *  1. La consulta lleva UNA sola igualdad y ningún `orderBy` → cero índices
 *     compuestos (regla de la casa). Si alguien agrega un `orderBy` "para
 *     ordenar bien", este test lo caza antes del deploy.
 *  2. Un fallo de lectura NO se muestra como «no tienes avisos». Ese silencio
 *     es exactamente lo que el punto 6 existe para eliminar.
 *  3. `leido_en` registra la PRIMERA apertura y no se reescribe nunca.
 *  4. Solo los roles destinatarios abren listener.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'

type Snap = { docs: Array<{ id: string; data: () => Record<string, unknown> }> }
type Siguiente = (s: Snap) => void
type Error_ = (e: unknown) => void

const listeners: Array<{ next: Siguiente; error: Error_ }> = []
const unsubs: Array<ReturnType<typeof vi.fn>> = []

const ts = (iso: string) => ({ toDate: () => new Date(iso) })

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, nombre: string) => ({ tipo: 'coleccion', nombre })),
  query: vi.fn((...partes: unknown[]) => ({ tipo: 'query', partes })),
  where: vi.fn((campo: string, op: string, valor: unknown) => ({ tipo: 'where', campo, op, valor })),
  orderBy: vi.fn(() => ({ tipo: 'orderBy' })),
  doc: vi.fn((_db, coleccion: string, id: string) => ({ path: coleccion + '/' + id })),
  updateDoc: vi.fn(async () => undefined),
  Timestamp: { now: () => ({ marca: 'AHORA', toDate: () => new Date('2026-12-04T12:00:00.000Z') }) },
  onSnapshot: vi.fn((_q, next: Siguiente, error: Error_) => {
    listeners.push({ next, error })
    const unsub = vi.fn()
    unsubs.push(unsub)
    return unsub
  }),
}))
vi.mock('../../firebase/config', () => ({ db: {} }))

const sesion = { user: undefined as { uid: string; rol: string } | undefined }
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => sesion }))

import { collection, onSnapshot, query, where, updateDoc } from 'firebase/firestore'
import { useAvisosCierre, veCampanaAvisos } from './useAvisosCierre'
import { ROLES_DESTINATARIOS, TIPO_AVISO_CIERRE } from '../../utils/sigp/obligacionCierre'

const emitir = (docs: Snap['docs']) =>
  act(() => { listeners[listeners.length - 1].next({ docs }) })

const fallar = () =>
  act(() => { listeners[listeners.length - 1].error(new Error('permission-denied')) })

const docAviso = (id: string, campos: Record<string, unknown>) => ({ id, data: () => campos })

const AVISO_T3 = {
  tipo: TIPO_AVISO_CIERRE,
  titulo: 'Cierra en 3 días hábiles',
  mensaje: 'CATAM — manifestar o descartar',
  leido: false,
  fecha: ts('2026-12-04T12:00:00.000Z'),
  ruta: '/licitaciones/lic1',
  licitacion_id: 'lic1',
  nivel: 'T3',
  dias_habiles_utiles: 3,
}

beforeEach(() => {
  listeners.length = 0
  unsubs.length = 0
  vi.mocked(onSnapshot).mockClear()
  vi.mocked(where).mockClear()
  vi.mocked(query).mockClear()
  vi.mocked(collection).mockClear()
  vi.mocked(updateDoc).mockClear()
  sesion.user = { uid: 'u-gerente', rol: 'gerencia_general' }
})

describe('veCampanaAvisos — quién ve la campana', () => {
  it('la ven los roles destinatarios, y nadie más', () => {
    expect(veCampanaAvisos('gerencia_general')).toBe(true)
    expect(veCampanaAvisos('gerencia_administrativa')).toBe(true)
    expect(veCampanaAvisos('admin')).toBe(true)
    // Desde el 26-dic-2026. Quien tiene que moverse antes del plazo es el
    // frente comercial, y sin estar en la lista de destinatarios no tenía
    // ningún aviso que leer: la campana se habilita con esa misma lista.
    expect(veCampanaAvisos('operacion_comercial')).toBe(true)
    expect(veCampanaAvisos('sst')).toBe(false)
    expect(veCampanaAvisos('tecnico')).toBe(false)
    // Ve el módulo, así que se le puede asignar un proceso y tiene que enterarse.
    expect(veCampanaAvisos('director_proyectos')).toBe(true)
    expect(veCampanaAvisos(undefined)).toBe(false)
  })

  it('el gate deriva de ROLES_DESTINATARIOS — no es una segunda lista', () => {
    // Si mañana se agrega un rol al nivel T1, la campana lo incluye SOLA.
    for (const rol of ROLES_DESTINATARIOS) expect(veCampanaAvisos(rol)).toBe(true)
  })
})

describe('useAvisosCierre — la suscripción', () => {
  it('rol sin avisos → no abre listener ni toca la colección', () => {
    sesion.user = { uid: 'u-sst', rol: 'sst' }
    const { result } = renderHook(() => useAvisosCierre())
    expect(onSnapshot).not.toHaveBeenCalled()
    expect(collection).not.toHaveBeenCalled()
    expect(result.current.avisos).toEqual([])
    expect(result.current.cargando).toBe(false)
  })

  it('sin sesión → tampoco abre listener', () => {
    sesion.user = undefined
    renderHook(() => useAvisosCierre())
    expect(onSnapshot).not.toHaveBeenCalled()
  })

  it('UNA sola igualdad y CERO orderBy — sin índice compuesto', () => {
    renderHook(() => useAvisosCierre())
    expect(collection).toHaveBeenCalledWith({}, 'notificaciones')
    expect(where).toHaveBeenCalledTimes(1)
    expect(where).toHaveBeenCalledWith('user_id', '==', 'u-gerente')
    // query(coleccion, where) y nada más: un segundo constraint pediría índice.
    const partes = vi.mocked(query).mock.calls[0]
    expect(partes).toHaveLength(2)
  })

  it('desmontar limpia el listener', () => {
    const { unmount } = renderHook(() => useAvisosCierre())
    unmount()
    expect(unsubs[0]).toHaveBeenCalledTimes(1)
  })
})

describe('useAvisosCierre — la lectura', () => {
  it('ordena de más reciente a más antiguo y deja los sin fecha al final', () => {
    const { result } = renderHook(() => useAvisosCierre())
    emitir([
      docAviso('viejo', { ...AVISO_T3, fecha: ts('2026-12-01T12:00:00.000Z') }),
      docAviso('sin_fecha', { ...AVISO_T3, fecha: undefined }),
      docAviso('nuevo', { ...AVISO_T3, fecha: ts('2026-12-04T12:00:00.000Z') }),
    ])
    expect(result.current.avisos.map((a) => a.id)).toEqual(['nuevo', 'viejo', 'sin_fecha'])
    expect(result.current.cargando).toBe(false)
  })

  it('cuenta los no leídos — eso es el badge', () => {
    const { result } = renderHook(() => useAvisosCierre())
    emitir([
      docAviso('a', { ...AVISO_T3, leido: false }),
      docAviso('b', { ...AVISO_T3, leido: true }),
      docAviso('c', { ...AVISO_T3, leido: false }),
    ])
    expect(result.current.sinLeer).toBe(2)
  })

  it('normaliza defensivamente lo que venga del documento', () => {
    const { result } = renderHook(() => useAvisosCierre())
    emitir([docAviso('raro', {
      tipo: 'otra_cosa',
      titulo: 42,                       // no string → ''
      mensaje: null,
      leido: 'si',                      // solo `true` cuenta como leído
      fecha: 'no-es-timestamp-ni-iso',  // string → se conserva tal cual
      ruta: 'licitaciones/lic1',        // sin '/' inicial → no navegable
      nivel: 'T9',                      // fuera de la lista → null
      dias_habiles_utiles: 'tres',      // no número → null
    })])
    const a = result.current.avisos[0]
    expect(a.titulo).toBe('')
    expect(a.mensaje).toBe('')
    expect(a.leido).toBe(false)
    expect(a.ruta).toBeNull()
    expect(a.nivel).toBeNull()
    expect(a.dias_habiles_utiles).toBeNull()
    expect(a.es_cierre).toBe(false)
    // Un aviso de otro `tipo` (los del flujo SST a técnicos) NO se marca
    // como de cierre, pero tampoco se oculta.
    expect(result.current.avisos).toHaveLength(1)
  })

  it('marca es_cierre solo para el tipo de la obligación', () => {
    const { result } = renderHook(() => useAvisosCierre())
    emitir([docAviso('x', AVISO_T3)])
    expect(result.current.avisos[0].es_cierre).toBe(true)
    expect(result.current.avisos[0].nivel).toBe('T3')
    expect(result.current.avisos[0].ruta).toBe('/licitaciones/lic1')
  })

  it('un fallo de lectura NO se muestra como «no tienes avisos»', () => {
    const { result } = renderHook(() => useAvisosCierre())
    fallar()
    expect(result.current.error).toBe(true)
    expect(result.current.cargando).toBe(false)
    expect(result.current.avisos).toEqual([])
  })
})

describe('useAvisosCierre — marcar leído', () => {
  it('escribe leido y la hora de la PRIMERA apertura', async () => {
    const { result } = renderHook(() => useAvisosCierre())
    emitir([docAviso('a1', { ...AVISO_T3, leido: false })])
    await act(async () => { await result.current.marcarLeido('a1') })
    expect(updateDoc).toHaveBeenCalledTimes(1)
    const [ref, patch] = vi.mocked(updateDoc).mock.calls[0]
    expect((ref as unknown as { path: string }).path).toBe('notificaciones/a1')
    expect(patch).toEqual({ leido: true, leido_en: { marca: 'AHORA', toDate: expect.any(Function) } })
  })

  it('con leido_en ya puesto NO lo reescribe — la métrica es la primera vez', async () => {
    const { result } = renderHook(() => useAvisosCierre())
    emitir([docAviso('a2', {
      ...AVISO_T3, leido: false, leido_en: ts('2026-12-04T13:00:00.000Z'),
    })])
    await act(async () => { await result.current.marcarLeido('a2') })
    expect(vi.mocked(updateDoc).mock.calls[0][1]).toEqual({ leido: true })
  })

  it('un aviso ya leído no se vuelve a escribir', async () => {
    const { result } = renderHook(() => useAvisosCierre())
    emitir([docAviso('a3', { ...AVISO_T3, leido: true })])
    await act(async () => { await result.current.marcarLeido('a3') })
    expect(updateDoc).not.toHaveBeenCalled()
  })

  it('un id que no está en la bandeja no escribe nada', async () => {
    const { result } = renderHook(() => useAvisosCierre())
    emitir([docAviso('a4', AVISO_T3)])
    await act(async () => { await result.current.marcarLeido('no-existe') })
    expect(updateDoc).not.toHaveBeenCalled()
  })

  it('marcar todos solo toca los no leídos', async () => {
    const { result } = renderHook(() => useAvisosCierre())
    emitir([
      docAviso('n1', { ...AVISO_T3, leido: false }),
      docAviso('l1', { ...AVISO_T3, leido: true }),
      docAviso('n2', { ...AVISO_T3, leido: false }),
    ])
    await act(async () => { await result.current.marcarTodosLeidos() })
    expect(updateDoc).toHaveBeenCalledTimes(2)
    const rutas = vi.mocked(updateDoc).mock.calls
      .map((c) => (c[0] as unknown as { path: string }).path).sort()
    expect(rutas).toEqual(['notificaciones/n1', 'notificaciones/n2'])
  })

  it('marcar leído NO apaga la obligación: el aviso vuelve mañana', async () => {
    // El hook solo escribe `leido`/`leido_en` sobre la notificación. Nada de
    // lo que hace toca la licitación ni la proyección del aviso, así que la
    // corrida del día siguiente vuelve a sonar si el plazo sigue vivo.
    const { result } = renderHook(() => useAvisosCierre())
    emitir([docAviso('a5', AVISO_T3)])
    await act(async () => { await result.current.marcarLeido('a5') })
    const patch = vi.mocked(updateDoc).mock.calls[0][1] as unknown as Record<string, unknown>
    expect(Object.keys(patch).sort()).toEqual(['leido', 'leido_en'])
  })

  it('el cambio de usuario reabre la suscripción con el uid nuevo', async () => {
    const { rerender } = renderHook(() => useAvisosCierre())
    expect(onSnapshot).toHaveBeenCalledTimes(1)
    sesion.user = { uid: 'u-admin', rol: 'admin' }
    rerender()
    await waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(2))
    expect(unsubs[0]).toHaveBeenCalled()
    expect(where).toHaveBeenLastCalledWith('user_id', '==', 'u-admin')
  })
})

describe('avisos leídos viejos', () => {
  const haceDias = (n: number) => ts(new Date(Date.now() - n * 86_400_000).toISOString())

  it('los leídos de más de 7 días se ocultan; lo sin leer se ve siempre', () => {
    const { result } = renderHook(() => useAvisosCierre())
    emitir([
      docAviso('viejo-leido', { ...AVISO_T3, leido: true, fecha: haceDias(8) }),
      docAviso('viejo-sin-leer', { ...AVISO_T3, leido: false, fecha: haceDias(30) }),
      docAviso('reciente-leido', { ...AVISO_T3, leido: true, fecha: haceDias(6) }),
      docAviso('sin-fecha', { ...AVISO_T3, leido: true, fecha: undefined }),
    ])
    expect(result.current.avisos.map(a => a.id).sort())
      .toEqual(['reciente-leido', 'sin-fecha', 'viejo-sin-leer'])
    expect(result.current.sinLeer).toBe(1)
  })
})
