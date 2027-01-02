/**
 * LA CORRIDA NO SE MUERE EN SILENCIO.
 *
 * El 28-dic-2026 a las 6:30 la corrida creó sus 25 nacimientos y murió en el
 * primer lote del refresco. No quedó registro de la corrida, la marca no se
 * movió, y nadie se enteró: el panel seguía mostrando la corrida del día
 * anterior como si todo estuviera al día.
 *
 * LA CAUSA, verificada contra el SDK real:
 *
 *     batch.update(ref, { cronograma: {...}, 'cronograma.manifestacion': ts })
 *     → Error: Value for argument "dataOrField" is not a valid update map.
 *       Field "cronograma" was specified multiple times.
 *
 * Lo lanza `update()` en el acto —no el commit—, así que bastaba UN documento
 * cuyo cronograma hubiera cambiado Y que además trajera plazo del dato abierto
 * para llevarse por delante los 400 del lote y todo lo que venía después.
 *
 * Este archivo fija las tres cosas que impiden que vuelva a pasar:
 *   1. el patch y el plazo se funden en UN mapa sin claves en conflicto;
 *   2. una guarda que atrapa el PRÓXIMO choque, el que todavía no cometimos;
 *   3. un documento malo se salta y se cuenta — no tumba el lote;
 *   4. si un tramo falla, la corrida queda registrada como incompleta y la
 *      marca NO avanza, para que la siguiente retome la misma ventana.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  fusionarManifestacionEnPatch, campoEnConflicto,
  TRAMOS_CORRIDA, corridaIncompleta, fraseCorridaIncompleta,
  marcaSiguiente, ultimaPublicacion, construirRegistroCorrida, avanzarEstadoRadar,
  ESTADO_RADAR_INICIAL,
  type EstadoRadar, type RegistroCorridaRadar,
} from '../radarCorrida'
import { leerSaludRadar, TRAMO_LABEL } from '../saludRadar'
import {
  ROLES_AVISO_RADAR, hayQueAvisarDelRadar, construirAvisoRadar, idAvisoRadar,
} from '../obligacionCierre'

const TS = { _ts: 'una fecha' } as unknown
const OTRO_TS = { _ts: 'otra fecha' } as unknown
const ABIERTO = { manifestacion: TS, sorteo: null, leido_en: TS, en_conflicto: false }
const REGISTRO = { por: 'radar_secop', en: TS, fuente: 'dato_abierto' }
const APORTE = { abierto: ABIERTO, fecha: TS, registro: REGISTRO }

// ── 1. La fusión ─────────────────────────────────────────────────────────────

describe('fusionarManifestacionEnPatch — el choque que mató la corrida', () => {
  it('EL CASO REAL: el patch trae cronograma y además hay plazo del dato abierto', () => {
    const patch = {
      cronograma: { cierre: TS, publicacion: TS, manifestacion: null },
      estado_fuente: 'seleccionado',
    }
    const salida = fusionarManifestacionEnPatch(patch, APORTE)

    // Lo que hundía la corrida: las dos claves juntas.
    expect(salida['cronograma.manifestacion']).toBeUndefined()
    expect(campoEnConflicto(salida)).toBeNull()

    // Y la fecha SÍ quedó escrita, dentro del cronograma que el patch traía —
    // sin perder el cierre ni la publicación.
    expect(salida.cronograma).toEqual({
      cierre: TS, publicacion: TS, manifestacion: TS,
    })
    expect(salida.manifestacion_registro).toEqual(REGISTRO)
    expect(salida.cronograma_abierto).toEqual(ABIERTO)
    expect(salida.estado_fuente).toBe('seleccionado')
  })

  it('sin cronograma en el patch, la fecha entra por la ruta con punto', () => {
    const salida = fusionarManifestacionEnPatch({ estado_fuente: 'abierto' }, APORTE)
    expect(salida['cronograma.manifestacion']).toBe(TS)
    expect(salida.cronograma).toBeUndefined()
    expect(campoEnConflicto(salida)).toBeNull()
  })

  it('la ruta con punto es deliberada: un `cronograma` entero borraría el cierre', () => {
    // Si algún día alguien "simplifica" esto a `cronograma: { manifestacion }`,
    // el documento pierde cierre y publicación. Queda fijado acá.
    const salida = fusionarManifestacionEnPatch({}, APORTE)
    expect(Object.keys(salida)).not.toContain('cronograma')
  })

  it('el plazo manda sobre el del patch cuando el cronograma viene en el patch', () => {
    const patch = { cronograma: { cierre: TS, manifestacion: OTRO_TS } }
    const salida = fusionarManifestacionEnPatch(patch, APORTE)
    expect((salida.cronograma as Record<string, unknown>).manifestacion).toBe(TS)
  })

  it('sin fecha que gobierne, se guarda el dato abierto y nada más', () => {
    const salida = fusionarManifestacionEnPatch(
      { cronograma: { cierre: TS } }, { ...APORTE, fecha: null })
    expect(salida.cronograma_abierto).toEqual(ABIERTO)
    expect(salida.manifestacion_registro).toBeUndefined()
    expect(salida['cronograma.manifestacion']).toBeUndefined()
    expect(salida.cronograma).toEqual({ cierre: TS })
  })

  it('sin aporte, el patch pasa igual (y es una copia, no el mismo objeto)', () => {
    const patch = { estado_fuente: 'abierto' }
    const salida = fusionarManifestacionEnPatch(patch, null)
    expect(salida).toEqual(patch)
    expect(salida).not.toBe(patch)
  })
})

// ── 2. La guarda del próximo choque ──────────────────────────────────────────

describe('campoEnConflicto — el cinturón', () => {
  it('reproduce el mapa EXACTO que Firestore rechazó el 28-dic', () => {
    expect(campoEnConflicto({
      cronograma: { cierre: TS },
      'cronograma.manifestacion': TS,
      actualizado_por: 'radar_secop',
    })).toBe('cronograma')
  })

  it('no se inventa conflictos donde no los hay', () => {
    expect(campoEnConflicto({
      'cronograma.manifestacion': TS,
      cronograma_abierto: ABIERTO,
      estado_fuente: 'abierto',
    })).toBeNull()
    // `cronograma_abierto` NO es descendiente de `cronograma`: el prefijo
    // compartido no basta, hace falta el punto.
    expect(campoEnConflicto({ cronograma_abierto: ABIERTO, cronograma: {} })).toBeNull()
  })

  it('atrapa cualquier otro campo, no solo el cronograma', () => {
    expect(campoEnConflicto({ radar: {}, 'radar.fase': 'x' })).toBe('radar')
  })

  it('un mapa vacío está sano', () => {
    expect(campoEnConflicto({})).toBeNull()
  })
})

// ── 3. El código de la corrida usa la fusión, no dos objetos sueltos ─────────

describe('la Cloud Function compone sus updates por el camino seguro', () => {
  const fuente = readFileSync(
    resolve(__dirname, '../../../..', 'functions-radar/src/index.ts'), 'utf8')

  it('no quedó ninguna ruta con punto suelta fuera de la fusión', () => {
    // La única mención permitida de la ruta con punto es la de la función pura
    // (que vive en `src/utils`), no la CF.
    expect(fuente).not.toContain("'cronograma.manifestacion'")
  })

  it('cada `lote.update` pasa por la fusión o por la guarda', () => {
    const updates = fuente.match(/lote\.update\(/g) ?? []
    expect(updates.length).toBeGreaterThan(0)
    expect(fuente).toContain('fusionarManifestacionEnPatch')
    expect(fuente).toContain('campoEnConflicto')
  })

  it('los tres lotes cuentan lo que saltan', () => {
    expect(fuente).toContain('saltados')
  })
})

// ── 4. Rastro de la corrida: dónde murió y si la marca puede avanzar ─────────

describe('el rastro de inicio y fin', () => {
  it('los tramos están en el orden en que ocurren', () => {
    expect(TRAMOS_CORRIDA).toEqual([
      'arranque', 'cosecha', 'identidad', 'plan', 'manifestacion',
      'nacimientos', 'refresco', 'solo_manifestacion', 'registro',
    ])
  })

  it('una corrida en curso que nunca cerró es una corrida incompleta', () => {
    const estado: EstadoRadar = {
      ...ESTADO_RADAR_INICIAL,
      en_curso: {
        corrida_id: '2026-12-28T11:30:02.787Z',
        iniciada_en: '2026-12-28T11:30:02.787Z',
        tramo: 'refresco',
      },
    }
    expect(corridaIncompleta(estado)).toEqual({
      iniciada_en: '2026-12-28T11:30:02.787Z', tramo: 'refresco',
    })
    expect(fraseCorridaIncompleta(estado))
      .toBe('La última corrida no terminó: 28 de diciembre de 2026, tramo «refresco»')
  })

  it('sin corrida en curso no hay aviso', () => {
    expect(corridaIncompleta(ESTADO_RADAR_INICIAL)).toBeNull()
    expect(fraseCorridaIncompleta(ESTADO_RADAR_INICIAL)).toBeNull()
  })

  it('el estado de las corridas viejas, sin el campo, no avisa nada', () => {
    // Retrocompatibilidad: `en_curso` no existe en los documentos anteriores.
    const viejo = { ...ESTADO_RADAR_INICIAL } as Record<string, unknown>
    delete viejo.en_curso
    expect(corridaIncompleta(viejo as unknown as EstadoRadar)).toBeNull()
  })

  it('cerrar la corrida borra el rastro', () => {
    const estado: EstadoRadar = {
      ...ESTADO_RADAR_INICIAL,
      en_curso: { corrida_id: 'c1', iniciada_en: 'c1', tramo: 'refresco' },
    }
    const registro = {
      ejecutada_en: '2026-12-28T12:00:00.000Z',
      modo: 'radar', ventana: { desde: '2026-12-14', hasta: '2026-12-28' },
      filas_vistas: 10, procesos_vistos: 10,
      por_veredicto: { si: 1, probable: 0, no: 9 },
      escritura: { creados: 1, refrescados: 0, sin_cambio: 0, cambios_materiales: [] },
      excluidos_por_piso: { procesos: 0, monto: 0 },
      evidencia_sin_texto: { total: 0 }, observados: { habrian_calificado: 0 },
      descartes: { con_texto_coincidente: 0 },
      volumen: { motivo: null }, marca_nueva: '2026-12-28',
    } as unknown as RegistroCorridaRadar
    expect(avanzarEstadoRadar(estado, registro).en_curso ?? null).toBeNull()
  })
})

describe('un tramo que falla no deja avanzar la marca', () => {
  const ventana = { hasta: '2026-12-28' }

  it('todo bien: la marca avanza', () => {
    expect(marcaSiguiente(ventana, true, '2026-12-27')).toBe('2026-12-28')
  })

  it('un tramo fallido: la marca se queda, y la próxima corrida retoma', () => {
    expect(marcaSiguiente(ventana, true, '2026-12-27', ['refresco'])).toBe('2026-12-27')
  })

  it('sin tramos fallidos, la lista vacía no estorba', () => {
    expect(marcaSiguiente(ventana, true, '2026-12-27', [])).toBe('2026-12-28')
  })

  it('el registro deja dicho que quedó incompleta y qué se saltó', () => {
    const r = construirRegistroCorrida(
      { modo: 'radar' } as unknown as Parameters<typeof construirRegistroCorrida>[0],
      { motivo: null } as unknown as Parameters<typeof construirRegistroCorrida>[1],
      { creados: 25, refrescados: 0, sin_cambio: 0, cambios_materiales: [] },
      '2026-12-27',
      { procesos: 0, monto: 0 } as unknown as Parameters<typeof construirRegistroCorrida>[4],
      undefined, undefined,
      { tramos_fallidos: ['refresco'], saltados: [{ doc_id: 'd1', numero_proceso: 'X-1', motivo: 'campo duplicado' }] },
    )
    expect(r.incompleta).toBe(true)
    expect(r.tramos_fallidos).toEqual(['refresco'])
    expect(r.saltados).toHaveLength(1)
  })

  it('una corrida sana no lleva el campo `incompleta` (ni un false de adorno)', () => {
    const r = construirRegistroCorrida(
      { modo: 'radar' } as unknown as Parameters<typeof construirRegistroCorrida>[0],
      { motivo: null } as unknown as Parameters<typeof construirRegistroCorrida>[1],
      { creados: 0, refrescados: 0, sin_cambio: 0, cambios_materiales: [] },
      '2026-12-28',
      { procesos: 0, monto: 0 } as unknown as Parameters<typeof construirRegistroCorrida>[4],
    )
    expect('incompleta' in r).toBe(false)
  })
})

// ── 5. Lo que el panel lee del documento ─────────────────────────────────────

describe('leerSaludRadar — defensiva, como todo lo que el panel lee de ahí', () => {
  it('lee la corrida abierta y qué estaba haciendo', () => {
    const s = leerSaludRadar({
      en_curso: { corrida_id: 'c', iniciada_en: '2026-12-28T11:30:02.787Z', tramo: 'refresco' },
      ultima_corrida: { ejecutada_en: '2026-12-27T19:00:11.000Z' },
    })
    expect(s.incompleta).toEqual({
      iniciada_en: '2026-12-28T11:30:02.787Z',
      tramo: 'refresco',
      que_hacia: 'actualización de los existentes',
    })
    // La frase que SIEMPRE se ve: la última que de verdad terminó.
    expect(s.ultima_completa).toBe('2026-12-27T19:00:11.000Z')
  })

  it('un tramo que no conocemos no se muestra como aviso', () => {
    // Un documento escrito por una versión futura no puede pintar un rojo que
    // nadie sabe leer.
    expect(leerSaludRadar({
      en_curso: { iniciada_en: '2026-12-28T11:30:00.000Z', tramo: 'tramo_que_no_existe' },
    }).incompleta).toBeNull()
  })

  it('el documento de antes de esta función no avisa nada', () => {
    const s = leerSaludRadar({ ultima_corrida: { ejecutada_en: '2026-12-27T19:00:11.000Z' } })
    expect(s.incompleta).toBeNull()
    expect(s.tramos_fallidos).toEqual([])
    expect(s.saltados).toEqual([])
  })

  it('sin documento, ni rojo ni fecha inventada', () => {
    expect(leerSaludRadar(null))
      .toEqual({ incompleta: null, ultima_completa: null, tramos_fallidos: [], saltados: [] })
  })

  it('saca los números de proceso de lo que se saltó', () => {
    const s = leerSaludRadar({
      ultima_corrida: {
        ejecutada_en: '2026-12-28T12:00:00.000Z',
        tramos_fallidos: ['refresco', 7],
        saltados: [
          { doc_id: 'a', numero_proceso: 'SM-SAMC-PT-002-2026', motivo: 'x' },
          { doc_id: 'b' },
          null,
        ],
      },
    })
    expect(s.tramos_fallidos).toEqual(['refresco'])
    expect(s.saltados).toEqual(['SM-SAMC-PT-002-2026'])
  })

  it('todos los tramos tienen una etiqueta en palabras de la gente', () => {
    for (const t of TRAMOS_CORRIDA) expect(TRAMO_LABEL[t]).toBeTruthy()
  })
})

// ── 6. La campana: el radar no puede avisar de su propia muerte ─────────────

describe('aviso a gerencia de que la corrida no terminó', () => {
  const RADAR = {
    iniciada_en: '2026-12-28T11:30:02.787Z',
    tramo: 'refresco',
    ultima_completa: '2026-12-27T19:00:11.000Z',
  }

  it('solo se avisa si hay una corrida sin cerrar', () => {
    expect(hayQueAvisarDelRadar(RADAR)).toBe(true)
    expect(hayQueAvisarDelRadar({ ...RADAR, iniciada_en: null })).toBe(false)
    expect(hayQueAvisarDelRadar(null)).toBe(false)
  })

  it('el aviso dice el día, el tramo y cuándo fue la última completa', () => {
    const a = construirAvisoRadar('uid-gg', RADAR, '2026-12-29')
    expect(a.titulo).toBe('El radar no terminó su corrida del 2026-12-28')
    expect(a.mensaje).toContain('«refresco»')
    expect(a.mensaje).toContain('la última corrida completa fue del 2026-12-27')
    expect(a.user_id).toBe('uid-gg')
    expect(a.leido).toBe(false)
    expect(a.ruta).toBe('/licitaciones')
    expect(a.dia_corrida_caida).toBe('2026-12-28')
  })

  it('sin ninguna corrida completa, lo dice en vez de callarlo', () => {
    expect(construirAvisoRadar('u', { ...RADAR, ultima_completa: null }, '2026-12-29').mensaje)
      .toContain('no hay registro de ninguna corrida completa')
  })

  it('un aviso por corrida caída y persona: el día siguiente no duplica', () => {
    // El id NO lleva el día de HOY, a propósito: si nadie lo leyó, la corrida
    // del día siguiente reescribe el mismo documento en vez de acumular.
    expect(idAvisoRadar('2026-12-28T11:30:02.787Z', 'uid-gg'))
      .toBe(idAvisoRadar('2026-12-28', 'uid-gg'))
    expect(idAvisoRadar('2026-12-28', 'uid-gg')).toBe('radar__2026-12-28__uid-gg')
  })

  it('va a gerencia general y admin', () => {
    expect(ROLES_AVISO_RADAR).toEqual(['gerencia_general', 'admin'])
  })
})

describe('con la fuente quieta la ventana no se corre sola', () => {
  const ventana = { hasta: '2027-01-08' }
  const filas = [
    { fecha_de_publicacion_del: '2026-12-22T09:00:00.000' },
    { fecha_de_publicacion_del: '2026-12-23T10:28:55.970' },
    {},
  ]

  it('la marca se queda en la última publicación que vio', () => {
    expect(ultimaPublicacion(filas)).toBe('2026-12-23')
    expect(marcaSiguiente(ventana, true, '2027-01-02', [], '2026-12-23')).toBe('2026-12-23')
  })

  it('con la fuente al día avanza hasta hoy, nunca más allá', () => {
    expect(marcaSiguiente(ventana, true, '2026-12-23', [], '2027-01-08')).toBe('2027-01-08')
    expect(marcaSiguiente(ventana, true, '2026-12-23', [], '2027-02-01')).toBe('2027-01-08')
  })

  it('sin ninguna fila publicada no se mueve', () => {
    expect(ultimaPublicacion([{}])).toBeNull()
    expect(marcaSiguiente(ventana, true, '2026-12-23', [], null)).toBe('2026-12-23')
    expect(marcaSiguiente(ventana, true, null, [], null)).toBe('2027-01-08')
  })
})
