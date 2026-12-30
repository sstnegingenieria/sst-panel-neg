import { describe, it, expect, vi, beforeEach } from 'vitest'

const addDoc = vi.fn(async (..._args: unknown[]) => ({ id: 'n1' }))

vi.mock('../../../firebase/config', () => ({ db: {} }))
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  collection: (_db: unknown, nombre: string) => nombre,
  doc: () => ({}),
  getDoc: async () => ({ exists: () => true, data: () => ({}) }),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  addDoc: (...args: unknown[]) => addDoc(...args),
}))

import { avisarAsignacionLicitacion, TIPO_AVISO_ASIGNADA } from '../avisoAsignacion'

const datos = {
  licitacionId: 'lic1', referencia: 'SAMC-9', objeto: 'Redes',
  asignado: { uid: 'com1', nombre: 'Persona Comercial' },
  actor: { uid: 'gg', nombre: 'Gina Gerente' },
}

describe('el aviso de que te asignaron un proceso', () => {
  beforeEach(() => addDoc.mockClear())

  it('sale de inmediato en la campana, con enlace al proceso', async () => {
    expect(await avisarAsignacionLicitacion(datos)).toBe(true)
    expect(addDoc).toHaveBeenCalledTimes(1)
    expect(addDoc.mock.calls[0][0]).toBe('notificaciones')
    expect(addDoc.mock.calls[0][1]).toMatchObject({
      user_id: 'com1', tipo: TIPO_AVISO_ASIGNADA, leido: false,
      titulo: 'Te asignaron un proceso · SAMC-9', ruta: '/licitaciones/lic1',
    })
  })

  it('a quien se lo asigna a sí mismo no se le avisa', async () => {
    await avisarAsignacionLicitacion({ ...datos, actor: datos.asignado })
    expect(addDoc).not.toHaveBeenCalled()
  })
})
