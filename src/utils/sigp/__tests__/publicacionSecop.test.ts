import { describe, it, expect } from 'vitest'
import {
  aunNoPublicado, demasiadoSinPublicar, llevaAlIngreso, recienPublicado, yaSePublico,
} from '../publicacionSecop'
import { repartirRadar, type LicitacionConId } from '../bandejaLicitaciones'
import { patchRadarSobreExistente } from '../radarCorrida'
import { planearAviso, planearAvisoManifestacion, construirAvisoRadar } from '../obligacionCierre'
import type { ProcesoParaAviso } from '../obligacionCierre'
import { diaEnPalabras } from '../republicados'
import type { LicitacionDetectada } from '../secopMapeo'

const INGRESO = 'https://community.secop.gov.co/STS/Users/Login/Index'
const DIRECTO = 'https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.1'
const ts = (iso: string) => ({ toDate: () => new Date(iso) })

/** Los dos casos reales del 28-dic: ninguno trae enlace ni fecha de publicación. */
const borrador = {
  origen: 'secop_ii', estado_fuente: 'borrador', url_proceso: INGRESO,
  cronograma: { publicacion: null },
}
const enAprobacion = { ...borrador, estado_fuente: 'en_aprobacion' }

describe('aún no publicado', () => {
  it('borrador sin enlace ni fecha: sí', () => {
    expect(aunNoPublicado(borrador)).toBe(true)
  })

  it('en aprobación, que el portal sí muestra: no', () => {
    expect(aunNoPublicado(enAprobacion)).toBe(false)
  })

  it('con fecha de publicación o con enlace directo: no', () => {
    expect(aunNoPublicado({ ...borrador, cronograma: { publicacion: '2026-12-01' } })).toBe(false)
    expect(aunNoPublicado({ ...borrador, url_proceso: DIRECTO })).toBe(false)
  })

  it('lo que metió una persona no se toca', () => {
    expect(aunNoPublicado({ ...borrador, origen: 'manual' })).toBe(false)
  })

  it('cambiar de estado no es prueba de publicación', () => {
    expect(yaSePublico(enAprobacion)).toBe(false)
    expect(yaSePublico({ ...borrador, url_proceso: DIRECTO })).toBe(true)
  })

  it('solo el enlace de ingreso se retira', () => {
    expect(llevaAlIngreso(INGRESO)).toBe(true)
    expect(llevaAlIngreso(DIRECTO)).toBe(false)
    expect(llevaAlIngreso('https://otro-portal.example/proceso/1')).toBe(false)
  })

  it('sale a los 61 días, no a los 60', () => {
    const creado = ts('2026-10-01T12:00:00Z')
    expect(demasiadoSinPublicar(creado, '2026-11-30')).toBe(false)
    expect(demasiadoSinPublicar(creado, '2026-12-01')).toBe(true)
  })

  it('«Ya se publicó» dura lo que dice', () => {
    expect(recienPublicado('2026-12-20', '2026-12-28')).toBe(true)
    expect(recienPublicado('2026-12-01', '2026-12-28')).toBe(false)
    expect(recienPublicado(null, '2026-12-28')).toBe(false)
  })
})

describe('en el Radar van aparte', () => {
  const fila = (id: string, extra: Record<string, unknown>) => ({
    id, ...borrador, modalidad: 'menor_cuantia', estado: 'detectada', radar: null,
    entidad: { departamento: 'Cundinamarca', ciudad: 'Fusagasugá' },
    cronograma: { publicacion: null, manifestacion: null, sorteo: null, cierre: null },
    creado_en: ts('2026-12-28T11:30:00Z'), ...extra,
  }) as unknown as LicitacionConId

  it('ni trabajables ni vencidos, y los viejos salen', () => {
    const r = repartirRadar([
      fila('nuevo', {}),
      fila('viejo', { creado_en: ts('2026-09-01T12:00:00Z') }),
    ], '2026-12-28', 4)
    expect(r.proximos.map(l => l.id)).toEqual(['nuevo'])
    expect(r.proximosSalieron.map(l => l.id)).toEqual(['viejo'])
    expect([...r.vigentes, ...r.sinFecha, ...r.noAlcanza, ...r.revisionGerencia]).toEqual([])
  })
})

describe('el radar anota cuándo se publicó', () => {
  const doc = (extra: Record<string, unknown>) => ({
    ...borrador, cronograma: { publicacion: null, cierre: null }, ...extra,
  }) as unknown as LicitacionDetectada

  it('una sola vez, cuando aparece el enlace', () => {
    const { patch } = patchRadarSobreExistente(
      doc({}), doc({ url_proceso: DIRECTO, estado_fuente: 'publicado' }), '2026-12-29')
    expect(patch.publicado_en_secop_el).toBe('2026-12-29')
  })

  it('no la pone si solo cambió el estado, ni a lo ya publicado', () => {
    expect(patchRadarSobreExistente(doc({}), doc({ estado_fuente: 'en_aprobacion' }), '2026-12-29')
      .patch.publicado_en_secop_el).toBeUndefined()
    const publicado = doc({ url_proceso: DIRECTO, estado_fuente: 'publicado' })
    expect(patchRadarSobreExistente(publicado, publicado, '2026-12-29')
      .patch.publicado_en_secop_el).toBeUndefined()
  })
})

describe('sin publicar no hay avisos de vencimiento', () => {
  const p: ProcesoParaAviso = {
    id: 'x', consecutivo: '', numero_proceso: 'N-1', entidad_nombre: 'E', objeto: 'O',
    estado: 'detectada', cierre_iso: '2026-12-29', creado_en_iso: '2026-12-01',
    manifestacion_iso: '2026-12-29', modalidad: 'menor_cuantia',
    sin_recibir_ofertas: false, sin_publicar: true,
  }

  it('ni de cierre ni de manifestación', () => {
    expect(planearAviso(p, null, '2026-12-28')).toMatchObject({ enviar: false, motivo: 'sin_publicar' })
    expect(planearAvisoManifestacion(p, null, '2026-12-28'))
      .toMatchObject({ enviar: false, motivo: 'sin_publicar' })
  })
})

describe('un instante se nombra con su día en Bogotá', () => {
  // 04:59 UTC del 14 es 11:59 p. m. del 13 en Bogotá.
  it('en palabras', () => {
    expect(diaEnPalabras('2027-01-14T04:59:00.000Z')).toBe('13 de enero de 2027')
    expect(diaEnPalabras('2027-01-14')).toBe('14 de enero de 2027')
  })

  it('en el aviso del radar caído', () => {
    const aviso = construirAvisoRadar('u', {
      iniciada_en: '2026-12-29T01:00:00.000Z', tramo: 'refresco', ultima_completa: null,
    }, '2026-12-29')
    expect(aviso.titulo).toContain('2026-12-28')
  })
})
