/**
 * NACER POR LA PUERTA
 *
 * Lo que más importa acá no es que el documento quede bonito: es que cumpla
 * UNA POR UNA las condiciones del `create` de `firestore.rules`. Si alguna
 * falla, la escritura muere con 403 y la persona ve un error sin motivo. Por
 * eso el primer bloque de pruebas es la regla, copiada condición por condición.
 */

import { describe, it, expect } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import {
  construirLicitacionDePuerta, docIdPuerta, LA_FECHA_DE_LA_FICHA_SE_ESCRIBE,
} from '../puertaEscritura'
import { planearLote, indicePorNoticeUid } from '../puertaLote'
import type { Renglon } from '../puertaLote'

const UID = 'uid-de-karen'
const AHORA = Timestamp.fromDate(new Date('2026-12-27T10:00:00Z'))
const PLAN = { turno_id: 'turno-abc', leidos: 20 }

function renglonQueNace(extra: Record<string, unknown> = {}): Renglon {
  const p = planearLote({
    turno_id: 'turno-abc',
    procesos: [{
      id_secop: 'CO1.NTC.11408169',
      referencia: 'MC-100-2026 (Presentación de oferta)',
      referencia_sin_fase: 'MC-100-2026',
      entidad: 'ALCALDIA DE CHIA',
      descripcion: 'MANTENIMIENTO DE LA CUBIERTA DE LA SEDE ADMINISTRATIVA',
      fase: 'Presentación de oferta',
      estado: 'Publicado',
      publicacion_iso: '2026-12-23T15:21:00-05:00',
      cuantia_cop: 85_000_000,
      palabra_origen: 'mantenimiento',
      ofertas_desde_iso: '2099-01-15T12:00:00-05:00',
      ...extra,
    }],
  }, indicePorNoticeUid([]))
  return p.renglones[0]
}

describe('puerta · el documento cumple el `create` de las reglas', () => {
  const doc = construirLicitacionDePuerta(
    { renglon: renglonQueNace(), admitido_con_duda: false }, PLAN, UID, AHORA)

  it('`creado_por` es la persona de la sesión, no el sistema', () => {
    expect(doc.creado_por).toBe(UID)
  })
  it('nace en `detectada`', () => { expect(doc.estado).toBe('detectada') })
  it('nace `activa`', () => { expect(doc.activa).toBe(true) })
  it('nace SIN consecutivo: el LIC se quema al materializar', () => {
    expect(doc.consecutivo).toBe('')
  })
  it('`numero_proceso` NO va vacío', () => {
    expect(doc.numero_proceso).toBe('MC-100-2026')
    expect(doc.numero_proceso).not.toBe('')
  })
  it('`semaforo_version` NO va vacío', () => {
    expect(doc.semaforo_version).not.toBe('')
  })
  it('nace sin asignación y sin responsable', () => {
    // La regla admite '' o el uid de quien crea. '' es lo honesto: confirmar un
    // turno de lectura no es hacerse cargo de doce procesos.
    expect(doc.asignacion_registro ?? null).toBeNull()
    expect(doc.responsable_uid).toBe('')
  })
})

describe('puerta · los dos identificadores no se mezclan', () => {
  const doc = construirLicitacionDePuerta(
    { renglon: renglonQueNace(), admitido_con_duda: false }, PLAN, UID, AHORA)

  it('`id_secop` queda en null: el del dato abierto es CO1.REQ y no se ve', () => {
    // Meter el CO1.NTC acá rompería el emparejamiento del radar, que busca por
    // CO1.REQ. Son dos espacios de identificadores distintos.
    expect(doc.id_secop).toBeNull()
  })

  it('el CO1.NTC viaja en `url_proceso`, que es de donde el puente lo saca', () => {
    expect(doc.url_proceso).toContain('noticeUID=CO1.NTC.11408169')
    expect(doc.url_proceso).toContain('community.secop.gov.co/Public/')
  })

  it('el doc id es determinístico y lleva su propio prefijo', () => {
    expect(docIdPuerta('CO1.NTC.11408169')).toBe('puerta_CO1_NTC_11408169')
    expect(docIdPuerta('co1.ntc.42')).toBe(docIdPuerta('CO1.NTC.42'))
  })

  it('el doc id NO se parece al del radar: no se finge un parentesco', () => {
    expect(docIdPuerta('CO1.NTC.42').startsWith('secop_')).toBe(false)
    expect(docIdPuerta('CO1.NTC.42').startsWith('hist_')).toBe(false)
  })
})

describe('puerta · lo que el botón no puede saber nace en su centinela', () => {
  const doc = construirLicitacionDePuerta(
    { renglon: renglonQueNace(), admitido_con_duda: false }, PLAN, UID, AHORA)

  it('usa LOS MISMOS centinelas del radar, no unos nuevos', () => {
    expect(doc.categoria_unspsc).toBeNull()
    expect(doc.entidad.nit).toBe('')
    expect(doc.entidad.departamento).toBe('')
    expect(doc.lotes).toBe(1)
  })

  it('la fecha de publicación sí viaja cuando el buscador la dio', () => {
    expect(doc.cronograma.publicacion).not.toBeNull()
    expect(doc.cronograma.publicacion!.toDate().toISOString())
      .toBe(new Date('2026-12-23T15:21:00-05:00').toISOString())
  })

  it('las fechas que el buscador no da quedan en null, no en hoy', () => {
    expect(doc.cronograma.manifestacion).toBeNull()
    expect(doc.cronograma.sorteo).toBeNull()
  })

  it('el plazo de ofertas del listado queda como cierre', () => {
    expect(doc.cronograma.cierre?.toDate().toISOString())
      .toBe('2099-01-15T17:00:00.000Z')
  })

  it('sin fecha de publicación no se inventa ninguna', () => {
    const d = construirLicitacionDePuerta(
      { renglon: renglonQueNace({ publicacion_iso: null }), admitido_con_duda: false },
      PLAN, UID, AHORA)
    expect(d.cronograma.publicacion).toBeNull()
  })

  it('no se escribe procedencia de una manifestación que nadie leyó', () => {
    expect(doc.manifestacion_registro).toBeNull()
  })
})

describe('puerta · la modalidad no se adivina', () => {
  it('nace en mínima cuantía y el semáforo pide que la lean', () => {
    // El buscador tiene el filtro de modalidad pero es de selección única:
    // usarlo multiplicaría las búsquedas por cuatro. Adivinarla por la fase
    // sería peor que no saberla — «Presentación de oferta» le pasa a las cuatro.
    const doc = construirLicitacionDePuerta(
      { renglon: renglonQueNace(), admitido_con_duda: false }, PLAN, UID, AHORA)
    expect(doc.modalidad).toBe('minima_cuantia')
    expect(doc.semaforo_motivos).toContain('REQUIERE_LECTURA')
  })

  it('la fase no cambia la modalidad, diga lo que diga', () => {
    for (const fase of ['Presentación de oferta', 'Manifestación de interés', 'Sorteo']) {
      const d = construirLicitacionDePuerta(
        { renglon: renglonQueNace({ fase }), admitido_con_duda: false }, PLAN, UID, AHORA)
      expect(d.modalidad, fase).toBe('minima_cuantia')
    }
  })
})

describe('puerta · el rastro del turno', () => {
  it('guarda quién, cuándo, de qué turno y con qué palabra', () => {
    const doc = construirLicitacionDePuerta(
      { renglon: renglonQueNace(), admitido_con_duda: false }, PLAN, UID, AHORA)
    expect(doc.puerta).toEqual({
      turno_id: 'turno-abc',
      leidos: 20,
      confirmado_por: UID,
      palabra_origen: 'mantenimiento',
      admitido_con_duda: false,
      motivo_duda: null,
    })
    expect(doc.creado_en).toBe(AHORA)
  })

  it('distingue «el filtro lo aprobó» de «una persona lo admitió igual»', () => {
    // Sin esta diferencia no hay forma de revisar después si el filtro se
    // quedó corto: todo se vería igual de aprobado.
    const dudoso = planearLote({
      turno_id: 't',
      procesos: [{
        id_secop: 'CO1.NTC.9', referencia: 'X-1', referencia_sin_fase: 'X-1',
        entidad: 'E',
        // Una torre de control NO es «el lugar del ascensor»: es una
        // estructura que NEG interviene. Por eso queda por verificar, y por
        // eso sirve de caso para la duda (desde el 27-dic-2026 «ascensores
        // de la sede» SALE: la sede solo dice dónde está el equipo).
        descripcion: 'OBRAS PARA LA ADECUACION ASCENSOR EN TORRE DE CONTROL',
        palabra_origen: 'mantenimiento',
        ofertas_desde_iso: '2099-01-15T12:00:00-05:00',
      }],
    }, indicePorNoticeUid([])).renglones[0]
    expect(dudoso.destino).toBe('por_verificar')

    const doc = construirLicitacionDePuerta(
      { renglon: dudoso, admitido_con_duda: true }, PLAN, UID, AHORA)
    expect(doc.puerta!.admitido_con_duda).toBe(true)
    expect(doc.puerta!.motivo_duda).toContain('leer el alcance')
  })

  it('no vino del radar ni finge haber venido', () => {
    const doc = construirLicitacionDePuerta(
      { renglon: renglonQueNace(), admitido_con_duda: false }, PLAN, UID, AHORA)
    expect(doc.radar).toBeNull()
    expect(doc.origen).toBe('secop_ii')
    expect(doc.revisado_por).toBeNull()
  })
})

describe('puerta · se niega a construir lo que no debe', () => {
  it('sin identificador del aviso NO construye', () => {
    const sinId = planearLote({
      turno_id: 't',
      procesos: [{
        id_secop: null, referencia: 'X-1', referencia_sin_fase: 'X-1',
        entidad: 'E', descripcion: 'MANTENIMIENTO DE CUBIERTA DE LA SEDE',
      }],
    }, indicePorNoticeUid([])).renglones[0]
    expect(() => construirLicitacionDePuerta(
      { renglon: sinId, admitido_con_duda: true }, PLAN, UID, AHORA))
      .toThrow(/identificador/)
  })

  it('sin fila válida NO construye', () => {
    const malo: Renglon = {
      destino: 'malformada', fila: null, motivo: 'x', familia: null,
      es_interventoria: false, ya_estaba_en: null, campos_descartados: [],
    }
    expect(() => construirLicitacionDePuerta(
      { renglon: malo, admitido_con_duda: false }, PLAN, UID, AHORA))
      .toThrow(/fila válida/)
  })
})

describe('puerta · la fecha de manifestación leída en la ficha', () => {
  it('nace marcada como leída por el buscador, firmada por quien confirma', () => {
    const d = construirLicitacionDePuerta({
      renglon: renglonQueNace(), admitido_con_duda: false,
      manifestacion_ficha: '2027-01-21T18:00:00-05:00',
    }, PLAN, UID, AHORA)
    expect(d.cronograma.manifestacion?.toDate().toISOString())
      .toBe('2027-01-21T23:00:00.000Z')
    expect(d.manifestacion_registro).toEqual({ por: UID, en: AHORA, fuente: 'ficha_buscador' })
  })

  it('el interruptor sigue apagado hasta comparar cinco', () => {
    expect(LA_FECHA_DE_LA_FICHA_SE_ESCRIBE).toBe(false)
  })
})
