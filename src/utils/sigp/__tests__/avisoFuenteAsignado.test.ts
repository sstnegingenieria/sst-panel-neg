import { describe, it, expect } from 'vitest'
import { avisosAlAsignado, TIPO_AVISO_FUENTE } from '../avisoFuenteAsignado'
import { esRutaDeEscrituraPermitida, rutaAvisoFuente } from '../radarRutas'
import type { Licitacion } from '../../../types/sigp/licitacion'
import type { LicitacionDetectada } from '../secopMapeo'

const HOY = '2026-12-29'
const dia = (iso: string) => `${iso}T05:00:00.000Z`

const asignado = (extra: Record<string, unknown> = {}) => ({
  estado: 'en_preparacion', responsable_uid: 'com2',
  asignacion_registro: { por: 'gg' }, numero_proceso: 'SAMC-9', consecutivo: '',
  entidad: { nombre: 'ALCALDÍA X' }, objeto: 'Redes', estado_fuente: 'abierto',
  cronograma: { cierre: dia('2027-01-12') }, ...extra,
} as unknown as Partial<Licitacion>)

const patch = (extra: Record<string, unknown>) => extra as Partial<LicitacionDetectada>

describe('avisos al asignado desde la corrida del radar', () => {
  it('cambió el cierre: uno, a quien lo tiene, con las dos fechas', () => {
    const [a, ...resto] = avisosAlAsignado(
      'lic1', asignado(), patch({ cronograma: { cierre: dia('2027-01-19') } }), HOY)
    expect(resto).toEqual([])
    expect(a.doc).toMatchObject({
      user_id: 'com2', tipo: TIPO_AVISO_FUENTE, titulo: 'Cambió el cierre · SAMC-9',
      ruta: '/licitaciones/lic1', leido: false,
    })
    expect(a.doc.mensaje).toContain('12 de enero')
    expect(a.doc.mensaje).toContain('19 de enero')
    expect(esRutaDeEscrituraPermitida(rutaAvisoFuente(a.id))).toBe(true)
  })

  it('cancelado y suspendido se nombran como lo que son', () => {
    const titulo = (estado_fuente: string) =>
      avisosAlAsignado('lic1', asignado(), patch({ estado_fuente }), HOY)[0].doc.titulo
    expect(titulo('cancelado')).toBe('Cancelado en SECOP · SAMC-9')
    expect(titulo('suspendido')).toBe('Suspendido en SECOP · SAMC-9')
  })

  it('asignado y todavía en «detectada»: también se le avisa', () => {
    expect(avisosAlAsignado(
      'lic1', asignado({ estado: 'detectada' }), patch({ estado_fuente: 'cancelado' }), HOY))
      .toHaveLength(1)
  })

  it('sin asignación formal no se avisa, aunque `responsable_uid` venga lleno', () => {
    expect(avisosAlAsignado(
      'lic1', asignado({ asignacion_registro: null }), patch({ estado_fuente: 'cancelado' }), HOY))
      .toEqual([])
  })

  it('descartado o cerrado: ya no es trabajo de nadie', () => {
    for (const estado of ['descartada', 'perdida', 'adjudicada']) {
      expect(avisosAlAsignado(
        'lic1', asignado({ estado }), patch({ estado_fuente: 'cancelado' }), HOY), estado)
        .toEqual([])
    }
  })

  it('un refresco sin ninguno de los dos hechos no avisa', () => {
    expect(avisosAlAsignado('lic1', asignado(), patch({ objeto: 'Otro texto' }), HOY)).toEqual([])
    expect(avisosAlAsignado(
      'lic1', asignado(), patch({ cronograma: { cierre: dia('2027-01-12') } }), HOY)).toEqual([])
  })
})
