import { describe, expect, it } from 'vitest'
import {
  CAMPO_MANIFESTACION,
  CAMPO_QUE_NO_ES_RESPALDO,
  CAMPO_SORTEO,
  DATASET_CRONOGRAMA,
  decidirManifestacion,
  fechaCronogramaAIso,
  IDS_POR_CONSULTA_CRONOGRAMA,
  lotesDeIds,
  mapearCronogramaAbierto,
  paramsCronograma,
  urlCronograma,
} from '../cronogramaAbierto'
import { fechaSecopAIso } from '../secopMapeo'

/**
 * Las fechas de este dataset vienen en UTC y las de `p6dx-8zbt` NO. Es el
 * hallazgo del bloque y lo que más caro sale confundir, así que va primero.
 */
describe('fechaCronogramaAIso — se lee como UTC, no como hora de Colombia', () => {
  it('Cogua SAMC-022-2026: el dato dice 22:00 y el portal 5:00 p. m.', () => {
    // Verificado contra el portal el 27-dic-2026.
    const iso = fechaCronogramaAIso('2027-01-06 22:00:00.0000000')
    expect(iso).toBe('2027-01-06T22:00:00.000Z')
    // 22:00Z son las 17:00 en Bogotá (UTC−5, sin horario de verano).
    const enBogota = new Date(iso!).toLocaleString('es-CO', {
      timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: false,
    })
    expect(enBogota).toContain('17:00')
  })

  it('NO aplica el desfase de Colombia: difiere de fechaSecopAIso en 5 horas', () => {
    // La misma cadena por los dos caminos. `fechaSecopAIso` la trata como hora
    // civil y le suma 5; acá no. Si alguien reemplaza una por otra, este test
    // cae: reutilizarla correría cada plazo 5 horas hacia adelante.
    const crudo = '2027-01-06T22:00:00'
    const comoCronograma = fechaCronogramaAIso(crudo)!
    const comoP6dx = fechaSecopAIso({ f: crudo } as never, 'f' as never)!
    const horas = (new Date(comoP6dx).getTime() - new Date(comoCronograma).getTime()) / 3_600_000
    expect(horas).toBe(5)
  })

  it('el vencimiento de San Mateo cae el 23-dic, no el 24', () => {
    // SM-SAMC-PT-002-2026: manifestación 2026-12-23 22:00Z = 5:00 p. m. del 23
    // en Bogotá. Leída mal, el proceso parecería vivo un día de más.
    const iso = fechaCronogramaAIso('2026-12-23 22:00:00.0000000')!
    const dia = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
    expect(dia).toBe('2026-12-23')
  })

  it('acepta la forma con T y la forma con espacio, y los 7 decimales', () => {
    expect(fechaCronogramaAIso('2026-11-05 01:33:01.4611613'))
      .toBe('2026-11-05T01:33:01.000Z')
    expect(fechaCronogramaAIso('2026-11-05T01:33:01')).toBe('2026-11-05T01:33:01.000Z')
    expect(fechaCronogramaAIso('2026-11-05')).toBe('2026-11-05T00:00:00.000Z')
  })

  it('nunca inventa un instante con lo que no entendió', () => {
    for (const malo of ['', '  ', 'ayer', '05/11/2026', '2026-13-01', '2026-02-31',
      '2026-11-05 25:00:00', '1889-01-01', null, undefined, 42, {}]) {
      expect(fechaCronogramaAIso(malo)).toBeNull()
    }
  })
})

describe('mapearCronogramaAbierto', () => {
  const fila = (id: string, man: string | null, sor: string | null = null) => ({
    id_del_proceso: id,
    ...(man === null ? {} : { [CAMPO_MANIFESTACION]: man }),
    ...(sor === null ? {} : { [CAMPO_SORTEO]: sor }),
  })

  it('agrupa por proceso y convierte las dos fechas', () => {
    const m = mapearCronogramaAbierto([
      fila('CO1.REQ.1', '2027-01-06 22:00:00', '2027-01-07 15:00:00'),
    ])
    expect(m.get('CO1.REQ.1')).toEqual({
      manifestacion: '2027-01-06T22:00:00.000Z',
      sorteo: '2027-01-07T15:00:00.000Z',
      en_conflicto: false,
    })
  })

  it('varias filas que dicen lo mismo son un solo dato, no un conflicto', () => {
    const m = mapearCronogramaAbierto([
      fila('CO1.REQ.1', '2027-01-06 22:00:00'),
      fila('CO1.REQ.1', '2027-01-06 22:00:00.0000000'),
      fila('CO1.REQ.1', null),
    ])
    expect(m.get('CO1.REQ.1')).toMatchObject({
      manifestacion: '2027-01-06T22:00:00.000Z', en_conflicto: false,
    })
  })

  it('filas que se contradicen: en conflicto y SIN fecha', () => {
    // Entre una fecha dudosa y ninguna, ninguna: una dudosa se parece
    // demasiado a una buena y nadie la verificaría.
    const m = mapearCronogramaAbierto([
      fila('CO1.REQ.1', '2027-01-06 22:00:00'),
      fila('CO1.REQ.1', '2027-01-09 22:00:00'),
    ])
    expect(m.get('CO1.REQ.1')).toMatchObject({ manifestacion: null, en_conflicto: true })
  })

  it('ignora filas sin id y no se cae con basura', () => {
    const m = mapearCronogramaAbierto([
      { id_del_proceso: '' }, { id_del_proceso: 7 }, {},
      fila('CO1.REQ.2', 'cualquier cosa'),
    ])
    expect(m.size).toBe(1)
    expect(m.get('CO1.REQ.2')).toMatchObject({ manifestacion: null, en_conflicto: false })
  })

  it('el sorteo ausente es null y no bloquea la manifestación', () => {
    // Solo el 46 % de las filas de la modalidad trae sorteo.
    const m = mapearCronogramaAbierto([fila('CO1.REQ.3', '2027-01-06 22:00:00')])
    expect(m.get('CO1.REQ.3')).toMatchObject({
      manifestacion: '2027-01-06T22:00:00.000Z', sorteo: null,
    })
  })
})

describe('la consulta', () => {
  it('pide solo las columnas que se usan y escapa la comilla simple', () => {
    const p = paramsCronograma(["CO1.REQ.1", "CO1.O'REQ"])
    expect(p.get('$select')).toBe(`id_del_proceso,${CAMPO_MANIFESTACION},${CAMPO_SORTEO}`)
    expect(p.get('$where')).toBe(`id_del_proceso in('CO1.REQ.1','CO1.O''REQ')`)
    expect(p.get('$limit')).not.toBeNull()
  })

  it('la URL apunta al dataset medido', () => {
    expect(DATASET_CRONOGRAMA).toBe('f3ev-294c')
    expect(urlCronograma(['x'])).toContain('/resource/f3ev-294c.json?')
  })

  it('NO pide la columna que no es respaldo', () => {
    // `plazo_para_manifestaci_n_1` es el plazo para limitar a Mipymes, no un
    // respaldo del de interés: es anterior, y usarlo mandaría procesos vivos a
    // «Se vencieron». Si alguien lo agrega al select, este test cae.
    expect(paramsCronograma(['x']).get('$select')).not.toContain(CAMPO_QUE_NO_ES_RESPALDO)
  })

  it('parte los ids en lotes y no pierde ninguno', () => {
    const ids = Array.from({ length: 250 }, (_, i) => `CO1.REQ.${i}`)
    const lotes = lotesDeIds(ids)
    expect(lotes).toHaveLength(3)
    expect(lotes[0]).toHaveLength(IDS_POR_CONSULTA_CRONOGRAMA)
    expect(lotes.flat()).toEqual(ids)
    expect(lotesDeIds([])).toEqual([])
  })
})

describe('decidirManifestacion — lo que escribió una persona no se pisa', () => {
  const abierta = '2027-01-06T22:00:00.000Z'

  it('fuente portal: NO se escribe, ni aunque el dato abierto traiga otra fecha', () => {
    expect(decidirManifestacion({
      abierta, en_conflicto: false, tiene_fecha: true, fuente: 'portal',
    })).toEqual({ escribir: false, razon: 'la_escribio_una_persona' })
  })

  it('fecha vieja sin procedencia: se trata como de una persona', () => {
    // Antes de este bloque el radar no sabía traerla: si hay fecha y no hay
    // registro, la puso alguien a mano.
    expect(decidirManifestacion({
      abierta, en_conflicto: false, tiene_fecha: true, fuente: null,
    })).toEqual({ escribir: false, razon: 'procedencia_desconocida' })
  })

  it('sin fecha: se llena', () => {
    expect(decidirManifestacion({
      abierta, en_conflicto: false, tiene_fecha: false, fuente: null,
    })).toEqual({ escribir: true, razon: 'se_llena' })
  })

  it('fecha que trajo la corrida: se refresca', () => {
    expect(decidirManifestacion({
      abierta, en_conflicto: false, tiene_fecha: true, fuente: 'dato_abierto',
    })).toEqual({ escribir: true, razon: 'se_refresca' })
  })

  it('en conflicto o sin dato: no se escribe nada', () => {
    expect(decidirManifestacion({
      abierta, en_conflicto: true, tiene_fecha: false, fuente: null,
    }).escribir).toBe(false)
    expect(decidirManifestacion({
      abierta: null, en_conflicto: false, tiene_fecha: false, fuente: null,
    }).razon).toBe('el_dato_abierto_no_la_trae')
  })
})
