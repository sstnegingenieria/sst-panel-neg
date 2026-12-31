import { describe, it, expect } from 'vitest'
import {
  demasiadoSinPublicar, figuraComoBorrador, llevaAlIngreso, patchConfirmacionSecop,
  recienPublicado, situacionEnSecop, volverAPreguntarEl, yaSePublico,
} from '../publicacionSecop'
import { repartirRadar, type LicitacionConId } from '../bandejaLicitaciones'
import { patchRadarSobreExistente } from '../radarCorrida'
import {
  planearAviso, planearAvisoManifestacion, construirAvisoRadar,
} from '../obligacionCierre'
import { construirResumenes } from '../resumenDiario'
import type { ProcesoParaAviso } from '../obligacionCierre'
import { confirmadosPorElLote, type PlanLote } from '../puertaLote'
import { diaEnPalabras } from '../republicados'
import type { LicitacionDetectada } from '../secopMapeo'

const INGRESO = 'https://community.secop.gov.co/STS/Users/Login/Index'
const DIRECTO = 'https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.1'
const ts = (iso: string) => ({ toDate: () => new Date(iso) })

/** El caso real: publicado en SECOP y todavía «Borrador» en el dato abierto. */
const borrador = {
  origen: 'secop_ii', estado_fuente: 'borrador', url_proceso: INGRESO,
  cronograma: { publicacion: null },
}

describe('lo que el dato abierto permite decir', () => {
  it('borrador o en aprobación sin prueba: figura como borrador', () => {
    expect(figuraComoBorrador(borrador)).toBe(true)
    expect(figuraComoBorrador({ ...borrador, estado_fuente: 'en_aprobacion' })).toBe(true)
  })

  it('con fecha de publicación o enlace directo no hay duda; lo manual no se toca', () => {
    expect(figuraComoBorrador({ ...borrador, cronograma: { publicacion: '2026-12-23' } })).toBe(false)
    expect(figuraComoBorrador({ ...borrador, url_proceso: DIRECTO })).toBe(false)
    expect(figuraComoBorrador({ ...borrador, origen: 'manual' })).toBe(false)
  })

  it('cambiar de estado no es prueba de publicación', () => {
    expect(yaSePublico({ ...borrador, estado_fuente: 'en_aprobacion' })).toBe(false)
    expect(yaSePublico({ ...borrador, url_proceso: DIRECTO })).toBe(true)
  })

  it('solo el enlace de ingreso se retira', () => {
    expect(llevaAlIngreso(INGRESO)).toBe(true)
    expect(llevaAlIngreso(DIRECTO)).toBe(false)
    expect(llevaAlIngreso('https://otro-portal.example/proceso/1')).toBe(false)
  })
})

describe('la respuesta de una persona', () => {
  const con = (respuesta: 'publicado' | 'no_aparece', volver: string | null = null) =>
    ({ ...borrador, confirmacion_secop: { respuesta, volver_a_preguntar: volver } })

  it('quita la marca, o la baja hasta el día de volver a preguntar', () => {
    expect(situacionEnSecop(borrador, '2026-12-28')).toBe('por_confirmar')
    expect(situacionEnSecop(con('publicado'), '2026-12-28')).toBe('sin_duda')
    expect(situacionEnSecop(con('no_aparece', '2027-01-04'), '2027-01-03')).toBe('no_aparece')
    expect(situacionEnSecop(con('no_aparece', '2027-01-04'), '2027-01-04')).toBe('por_confirmar')
  })

  it('al republicarse, la respuesta del aviso viejo deja de valer', () => {
    const l = {
      ...borrador, id_secop: 'CO1.REQ.2',
      confirmacion_secop: {
        respuesta: 'publicado' as const, volver_a_preguntar: null, id_secop: 'CO1.REQ.1',
      },
    }
    expect(situacionEnSecop(l, '2026-12-28')).toBe('por_confirmar')
  })

  it('«ya está publicado» se deshace: vuelve la duda, con quién y cuándo', () => {
    const actor = { uid: 'u1', nombre: 'Ana' }
    const dijo = patchConfirmacionSecop(
      'publicado', actor, 'T1', '2026-12-28', 'R1').confirmacion_secop
    const deshecho = patchConfirmacionSecop(
      'deshecho', { uid: 'u2', nombre: 'Beto' }, 'T2', '2026-12-28', 'R1', dijo).confirmacion_secop
    expect(deshecho).toMatchObject({ por: 'u2', por_nombre: 'Beto', en: 'T2', anterior: dijo })
    expect(situacionEnSecop(
      { ...borrador, id_secop: 'R1', confirmacion_secop: deshecho }, '2026-12-28'))
      .toBe('por_confirmar')
    // Un solo paso atrás, por muchas veces que se cambie de idea.
    const otra = patchConfirmacionSecop(
      'publicado', actor, 'T3', '2026-12-28', 'R1', deshecho).confirmacion_secop
    expect(otra.anterior).not.toHaveProperty('anterior')
  })

  it('tres días hábiles saltan fin de semana y festivo', () => {
    // Jue 31-dic-2026 → lun 4, mar 5, mié 6 (el 1.º es festivo).
    expect(volverAPreguntarEl('2026-12-31')).toBe('2027-01-06')
  })

  it('queda con quién y cuándo', () => {
    const p = patchConfirmacionSecop(
      'no_aparece', { uid: 'u1', nombre: 'Ana' }, 'AHORA', '2026-12-28', 'CO1.REQ.1')
    expect(p.confirmacion_secop).toEqual({
      respuesta: 'no_aparece', por: 'u1', por_nombre: 'Ana', en: 'AHORA',
      volver_a_preguntar: '2026-12-31', id_secop: 'CO1.REQ.1',
    })
    expect(p.actualizado_por).toBe('u1')
  })

  it('lo que no aparece sale a los 61 días, no a los 60', () => {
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

describe('en el Radar', () => {
  const fila = (id: string, extra: Record<string, unknown> = {}) => ({
    id, ...borrador, modalidad: 'menor_cuantia', estado: 'detectada', radar: null,
    entidad: { departamento: 'Cundinamarca', ciudad: 'Fusagasugá' },
    cronograma: { publicacion: null, manifestacion: null, sorteo: null, cierre: null },
    creado_en: ts('2026-12-28T11:30:00Z'), ...extra,
  }) as unknown as LicitacionConId
  const noAparece = {
    confirmacion_secop: { respuesta: 'no_aparece', volver_a_preguntar: '2027-01-02' },
  }

  it('solo baja lo que alguien dijo que no aparece', () => {
    const r = repartirRadar([
      fila('duda'),
      fila('baja', noAparece),
      fila('viejo', { ...noAparece, creado_en: ts('2026-09-01T12:00:00Z') }),
    ], '2026-12-28', 4)
    expect(r.proximos.map(l => l.id)).toEqual(['baja'])
    expect(r.proximosSalieron.map(l => l.id)).toEqual(['viejo'])
    expect([...r.sinFecha, ...r.vigentes].map(l => l.id)).toEqual(['duda'])
  })
})

describe('se confirma solo', () => {
  const doc = (extra: Record<string, unknown>) => ({
    ...borrador, cronograma: { publicacion: null, cierre: null }, ...extra,
  }) as unknown as LicitacionDetectada

  it('el dato abierto trae el enlace: se anota una vez', () => {
    const { patch } = patchRadarSobreExistente(
      doc({}), doc({ url_proceso: DIRECTO, estado_fuente: 'publicado' }), '2026-12-29')
    expect(patch.publicado_en_secop_el).toBe('2026-12-29')
  })

  it('no anuncia lo que solo cambió de estado ni lo que ya confirmó una persona', () => {
    expect(patchRadarSobreExistente(doc({}), doc({ estado_fuente: 'en_aprobacion' }), '2026-12-29')
      .patch.publicado_en_secop_el).toBeUndefined()
    const confirmado = doc({ confirmacion_secop: { respuesta: 'publicado' } })
    expect(patchRadarSobreExistente(confirmado, doc({ url_proceso: DIRECTO }), '2026-12-29')
      .patch.publicado_en_secop_el).toBeUndefined()
  })

  it('el radar no pierde un enlace directo del mismo aviso', () => {
    for (const url_proceso of [INGRESO, '']) {
      expect(patchRadarSobreExistente(
        doc({ url_proceso: DIRECTO, id_secop: 'R1' }), doc({ url_proceso, id_secop: 'R1' }),
        '2026-12-29').patch.url_proceso).toBeUndefined()
    }
  })

  it('pero al republicarse manda el del aviso nuevo', () => {
    expect(patchRadarSobreExistente(
      doc({ url_proceso: DIRECTO, id_secop: 'R1' }), doc({ id_secop: 'R2' }), '2026-12-29')
      .patch.url_proceso).toBe(INGRESO)
  })

  it('el buscador lo encuentra: trae el enlace al que estaba en duda', () => {
    const plan = {
      rechazado: false,
      renglones: [
        { destino: 'ya_estaba', ya_estaba_en: 'a', fila: { url_ficha: DIRECTO } },
        { destino: 'ya_estaba', ya_estaba_en: 'b', fila: { url_ficha: DIRECTO } },
        { destino: 'por_verificar', ya_estaba_en: null, fila: { url_ficha: DIRECTO } },
      ],
    } as unknown as PlanLote
    expect(confirmadosPorElLote(plan, [
      { id: 'a', numero_proceso: 'A', ...borrador },
      { id: 'b', numero_proceso: 'B', ...borrador, url_proceso: DIRECTO },
    ])).toEqual([{ id: 'a', numero_proceso: 'A', url_ficha: DIRECTO }])
  })
})

describe('los avisos se conservan', () => {
  const p: ProcesoParaAviso = {
    id: 'x', consecutivo: '', numero_proceso: 'N-1', entidad_nombre: 'E', objeto: 'O',
    estado: 'detectada', cierre_iso: '2026-12-29', creado_en_iso: '2026-12-01',
    manifestacion_iso: '2026-12-29', modalidad: 'menor_cuantia',
    sin_recibir_ofertas: false, por_confirmar_en_secop: true,
  }

  it('de cierre y de manifestación, con la nota', () => {
    const cierre = planearAviso(p, null, '2026-12-28')
    expect(cierre.enviar).toBe(true)
    expect(planearAvisoManifestacion(p, null, '2026-12-28').enviar).toBe(true)
    const nota = (proceso: ProcesoParaAviso) => construirResumenes([{
      proceso,
      cierre: planearAviso(proceso, null, '2026-12-28'),
      manifestacion: planearAvisoManifestacion(proceso, null, '2026-12-28'),
    }], [{ uid: 'u', rol: 'admin', estado: 'activo' }], '2026-12-28')[0].items[0].nota
    expect(nota(p)).toContain('Por confirmar en SECOP')
    expect(nota({ ...p, por_confirmar_en_secop: false })).not.toContain('Por confirmar')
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
