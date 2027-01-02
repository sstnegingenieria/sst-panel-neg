import { describe, it, expect } from 'vitest'
import type { Timestamp } from 'firebase/firestore'
import {
  SECCIONES_BANDEJA, SECCION_LABEL, CAPACIDAD_SEMANAL_DEFAULT,
  avisoDeCobertura, hastaDondeLlegaLaCola, fechaEnPalabras,
  seccionDe, compitePorCupo, ordenarPorCierre, repartirPorCapacidad,
  fraseCanceladoEnSecop, conAvisosSinAtender,
  fechaQueGobierna, ordenarPorFechaQueGobierna,
  planIntercambioCupo, patchLiberarCupo, coincideBusqueda, contarSecciones,
  ESTADOS_ACTIVOS_BANDEJA, SEMAFORO_CHIP, SENAL_CHIP,
  repartirRadar, porQueNoAlcanza, manifestacionCerrada, sinFechaEnElOrigen,
  nacioVencida, vencioEsperando, capacidadSemanal,
  avisoAlFilo, faltaFechaManifestacion, CITA_FUENTE_RADAR,
  fueraDeZonaPrincipal, ordenarZonaPrincipalPrimero, ETIQUETA_FUERA_DE_ZONA,
  lecturaDeLaFuente, FRASE_FUENTE,
  clasificarManifestacion, manifestacionAbiertaAlDetectar,
  repartirPorPrioridad, esPrioritarioPara, TEXTO_ASIGNACION,
  fechaDeVencimiento, repartirVencidas, pideVerificarManifestacion,
  fechaEntregaValida, FECHA_ENTREGA_DEFAULT,
  enRevisionDeGerencia, compuertaManifestacion, TEXTO_MANIFESTACION,
  FASE_MANIFESTACION, FASE_PRESENTACION_OFERTA,
} from '../bandejaLicitaciones'
import type { LicitacionConId } from '../bandejaLicitaciones'
import {
  ESTADOS_LICITACION, SENAL_LABEL, ESTADOS_FUENTE_SECOP,
  ESTADOS_FUENTE_DETENIDOS, puedeTransicionarLicitacion,
} from '../../../types/sigp/licitacion'
import type {
  EstadoLicitacion, Licitacion, OrigenFecha, SenalClasificacion, Semaforo,
} from '../../../types/sigp/licitacion'

const ts = (ms: number) => ({ toMillis: () => ms } as unknown as Timestamp)
const AHORA = ts(1_000_000)
const ACTOR = { uid: 'uid-karen' }

let n = 0
const lic = (extra?: Partial<Licitacion> & { id?: string }): LicitacionConId => {
  n++
  return {
    id: extra?.id ?? `lic_${n}`,
    consecutivo: '', numero_proceso: `MC-${String(n).padStart(3, '0')}-2026`,
    id_secop: null, origen: 'secop_ii', url_proceso: '',
    entidad: { nombre: 'Entidad', nit: '', orden: '', departamento: '', ciudad: 'Bogotá' },
    objeto: 'Mantenimiento', categoria_unspsc: null,
    modalidad: 'minima_cuantia', presupuesto_oficial: 50_000_000, lotes: 1,
    cronograma: { publicacion: null, manifestacion: null, sorteo: null, cierre: null, adjudicacion: null },
    semaforo: 'verde', semaforo_motivos: [], semaforo_version: 'v1.0',
    semaforo_calculado_en: AHORA, override_manual: null,
    estado: 'en_evaluacion', motivo_descarte: null,
    oferta_neg: null, oferta_ganador: null, ganador: null,
    manifestaciones: null, ofertas_recibidas: null,
    migrado: false, capacidad_manual: null,
    radar: null,
    responsable_uid: 'u', creado_por: 'u', creado_en: AHORA,
    actualizado_por: 'u', actualizado_en: AHORA, activa: true,
    ...extra,
  } as LicitacionConId
}

const conCierre = (dias: number, extra?: Partial<Licitacion> & { id?: string }) =>
  lic({ ...extra, cronograma: { publicacion: null, manifestacion: null, sorteo: null, cierre: ts(dias * 86_400_000), adjudicacion: null } })

describe('seccionDe', () => {
  it('cada estado cae en exactamente una sección', () => {
    for (const e of ESTADOS_LICITACION) {
      const s = seccionDe({ estado: e })
      expect(SECCIONES_BANDEJA, e).toContain(s)
    }
  })

  it('descartada tiene sección propia — no es "cerrada"', () => {
    // Se reabre, y su motivo es lo que se quiere poder filtrar.
    expect(seccionDe({ estado: 'descartada' })).toBe('descartadas')
  })

  it('la PROCEDENCIA decide: una detectada del radar va a su propia sección', () => {
    const delRadar = {
      estado: 'detectada' as EstadoLicitacion,
      radar: {
        senal: 'texto_coincide' as const, terminos: ['redes'],
        vocabulario_version: 'v1.0', corrida: 'corr-1', fase: null, fases_previas: [], portafolio: null, origen_fecha: 'publicacion' as const,
      },
    }
    expect(seccionDe(delRadar)).toBe('radar')
  })

  it('una detectada TECLEADA A MANO se queda en activas: alguien la escribió a propósito', () => {
    expect(seccionDe({ estado: 'detectada', radar: null })).toBe('activas')
  })

  it('lo detectado por pista secundaria va al RADAR NORMAL (26-dic-2026)', () => {
    // Antes tenia cajon propio, separado por SEÑAL. Se quito: al comercial no
    // le interesa COMO lo capto el radar, le interesa si lo puede trabajar, y
    // la medicion de la primera semana (obra civil mal codificada, trabajo
    // real de NEG) dice que ese cajon prometia menos valor del que tenia.
    const pista = {
      estado: 'detectada' as const,
      radar: {
        senal: 'codigo_en_secundarios' as const, terminos: ['adecuacion'],
        vocabulario_version: 'v1.0', corrida: 'c1', fase: null,
        fases_previas: [], portafolio: null, origen_fecha: 'publicacion' as const,
      },
    }
    expect(seccionDe(pista)).toBe('radar')
    // Mismo destino que cualquier otra señal del radar: ni cajon ni pestaña.
    expect(SECCIONES_BANDEJA).not.toContain('pista_secundaria')
    expect(Object.keys(SECCION_LABEL)).not.toContain('pista_secundaria')
  })

  it('LA SEÑAL NO SE BORRA: sigue en el dato para poder medir despues', () => {
    // Punto 3 de la decision: se quita de la VISTA, no del documento. Sirve
    // para medir cuantos de estos se trabajan y cuantos se descartan.
    const pista = {
      estado: 'detectada' as const,
      radar: {
        senal: 'codigo_en_secundarios' as const, terminos: ['adecuacion'],
        vocabulario_version: 'v1.0', corrida: 'c1', fase: null,
        fases_previas: [], portafolio: null, origen_fecha: 'publicacion' as const,
      },
    }
    expect(pista.radar.senal).toBe('codigo_en_secundarios')
    expect(seccionDe(pista)).toBe(seccionDe({ ...pista, radar: { ...pista.radar, senal: 'texto_coincide' } }))
  })

  it('un HISTÓRICO sin el campo `radar` NO se va al radar (llega undefined)', () => {
    // Los ~350 del registro de Karen se escribieron antes de que el campo
    // existiera. Con `!== null` en `esDelRadar` darían true y aterrizarían en
    // la sección del radar, que es exactamente al revés.
    expect(seccionDe({ estado: 'detectada' })).toBe('activas')
  })

  it('los cinco terminales duros son cerradas', () => {
    for (const e of ['adjudicada', 'perdida', 'rechazada', 'revocada', 'desierta'] as EstadoLicitacion[]) {
      expect(seccionDe({ estado: e }), e).toBe('cerradas')
    }
  })

  it('lo que está en juego es activa', () => {
    for (const e of ESTADOS_ACTIVOS_BANDEJA) {
      expect(seccionDe({ estado: e }), e).toBe('activas')
    }
  })
})

describe('compitePorCupo', () => {
  it('verde y amarillo compiten', () => {
    for (const s of ['verde', 'amarillo'] as Semaforo[]) {
      expect(compitePorCupo({ semaforo: s, override_manual: null }), s).toBe(true)
    }
  })

  it('rojo NO compite: el portero no lo deja avanzar', () => {
    expect(compitePorCupo({ semaforo: 'rojo', override_manual: null })).toBe(false)
  })

  it('rojo CON override sí compite — ya nadie lo está frenando', () => {
    expect(compitePorCupo({
      semaforo: 'rojo',
      override_manual: { por: 'u', en: AHORA, motivo: 'vale la pena', semaforo_anterior: 'rojo' },
    })).toBe(true)
  })
})

describe('ordenarPorCierre', () => {
  it('lo que vence primero va primero', () => {
    const a = conCierre(30), b = conCierre(10), c = conCierre(20)
    expect([a, b, c].sort(ordenarPorCierre).map(x => x.id)).toEqual([b.id, c.id, a.id])
  })

  it('sin fecha de cierre va al FINAL — no se prioriza lo que no tiene reloj', () => {
    const sinFecha = lic()
    const con = conCierre(50)
    expect([sinFecha, con].sort(ordenarPorCierre)[0].id).toBe(con.id)
  })

  it('el orden es estable entre iguales (desempata por número de proceso)', () => {
    const a = conCierre(10, { id: 'a' })
    const b = conCierre(10, { id: 'b' })
    const uno = [a, b].sort(ordenarPorCierre).map(x => x.id)
    const dos = [b, a].sort(ordenarPorCierre).map(x => x.id)
    expect(uno).toEqual(dos)
  })
})

describe('repartirPorCapacidad', () => {
  it('una fila del RADAR ya no empuja fuera del cupo a una licitación real', () => {
    // EL DAÑO MEDIDO, reproducido: `repartirPorCapacidad` recibe las activas, y
    // las filas del radar nacen con `capacidad_manual: null`, así que entraban a
    // `libres`, se ordenaban por cierre y con el cupo lleno desplazaban trabajo
    // real. Aquí la del radar cierra ANTES, que es el caso que hacía daño.
    const real = conCierre(10, { id: 'real' })
    const traida = conCierre(1, {
      id: 'del_radar',
      estado: 'detectada',
      radar: { senal: 'texto_coincide', terminos: ['redes'], vocabulario_version: 'v1.0', corrida: 'c1', fase: null, fases_previas: [], portafolio: null, origen_fecha: 'publicacion' },
    })

    // Lo que hace la página: filtrar por sección y repartir SOLO las activas.
    const todas = [real, traida]
    const activas = todas.filter(l => seccionDe(l) === 'activas')
    const r = repartirPorCapacidad(activas, 1)

    expect(seccionDe(traida)).toBe('radar')
    expect(activas.map(l => l.id)).toEqual(['real'])
    expect(r.dentro.map(l => l.id)).toEqual(['real'])
    expect(r.fuera).toHaveLength(0)

    // Y la prueba de que el cupo era el problema: con la del radar DENTRO de
    // las activas —el comportamiento viejo— la real se habría ido fuera.
    const viejo = repartirPorCapacidad(todas, 1)
    expect(viejo.dentro.map(l => l.id)).toEqual(['del_radar'])
    expect(viejo.fuera.map(l => l.id)).toEqual(['real'])
  })

  it('el default documentado es 5', () => {
    expect(CAPACIDAD_SEMANAL_DEFAULT).toBe(5)
  })

  it('llena los cupos por fecha de cierre y el resto queda FUERA, no oculto', () => {
    const ls = [conCierre(50), conCierre(10), conCierre(20), conCierre(30)]
    const r = repartirPorCapacidad(ls, 2)
    expect(r.dentro).toHaveLength(2)
    expect(r.fuera).toHaveLength(2)
    // Nada se pierde: dentro + fuera + frenadas = todo lo que entró.
    expect(r.dentro.length + r.fuera.length + r.frenadas.length).toBe(ls.length)
    expect(r.dentro.map(x => x.cronograma.cierre?.toMillis?.()))
      .toEqual([10, 20].map(d => d * 86_400_000))
  })

  it('las rojas sin override no ocupan cupo: van a `frenadas`', () => {
    const roja = conCierre(1, { semaforo: 'rojo', semaforo_motivos: ['MODALIDAD_SIN_HISTORIAL'] })
    const verde = conCierre(40)
    const r = repartirPorCapacidad([roja, verde], 1)
    expect(r.frenadas.map(x => x.id)).toEqual([roja.id])
    expect(r.dentro.map(x => x.id)).toEqual([verde.id])
  })

  it('una fijada a mano ENTRA aunque cierre más tarde', () => {
    const tardia = conCierre(90, {
      capacidad_manual: { en_capacidad: true, por: 'u', en: AHORA, motivo: 'x', intercambio_con: null },
    })
    const temprana = conCierre(5)
    const r = repartirPorCapacidad([temprana, tardia], 1)
    expect(r.dentro.map(x => x.id)).toContain(tardia.id)
    expect(r.fuera.map(x => x.id)).toContain(temprana.id)
  })

  it('una bajada a mano queda FUERA aunque cierre mañana', () => {
    const bajada = conCierre(1, {
      capacidad_manual: { en_capacidad: false, por: 'u', en: AHORA, motivo: 'x', intercambio_con: null },
    })
    const otra = conCierre(40)
    const r = repartirPorCapacidad([bajada, otra], 5)
    expect(r.fuera.map(x => x.id)).toContain(bajada.id)
    expect(r.dentro.map(x => x.id)).toContain(otra.id)
  })

  it('CLAVE: si las fijadas superan el tope, NO se recorta la decisión humana', () => {
    // Se muestra que se pasaron (la UI lo dice); recortar en silencio una
    // decisión explícita sería peor que mostrar el exceso.
    const fijar = (d: number) => conCierre(d, {
      capacidad_manual: { en_capacidad: true, por: 'u', en: AHORA, motivo: 'x', intercambio_con: null },
    })
    const r = repartirPorCapacidad([fijar(1), fijar(2), fijar(3)], 2)
    expect(r.dentro).toHaveLength(3)
    expect(r.capacidad).toBe(2)
  })

  it('capacidad 0 deja todo fuera, sin romperse', () => {
    const r = repartirPorCapacidad([conCierre(1), conCierre(2)], 0)
    expect(r.dentro).toHaveLength(0)
    expect(r.fuera).toHaveLength(2)
  })

  it('capacidad negativa se trata como 0', () => {
    expect(repartirPorCapacidad([conCierre(1)], -3).capacidad).toBe(0)
  })
})

describe('planIntercambioCupo', () => {
  const entra = () => conCierre(5, { id: 'entra' })
  const sale = () => conCierre(1, { id: 'sale' })

  it('arma los DOS patches y se apuntan mutuamente', () => {
    const p = planIntercambioCupo(entra(), sale(), ACTOR, AHORA, 'cierra antes y el pliego ya está leído')
    expect(p).not.toBeNull()
    const cmEntra = p!.entra.patch.capacidad_manual as Record<string, unknown>
    const cmSale = p!.sale.patch.capacidad_manual as Record<string, unknown>
    expect(cmEntra.en_capacidad).toBe(true)
    expect(cmSale.en_capacidad).toBe(false)
    expect(cmEntra.intercambio_con).toBe('sale')
    expect(cmSale.intercambio_con).toBe('entra')
  })

  it('el motivo queda escrito en los dos lados, recortado', () => {
    const p = planIntercambioCupo(entra(), sale(), ACTOR, AHORA, '  urgente  ')
    expect((p!.entra.patch.capacidad_manual as { motivo: string }).motivo).toBe('urgente')
    expect((p!.sale.patch.capacidad_manual as { motivo: string }).motivo).toBe('urgente')
  })

  it('RECHAZO: sin motivo no hay intercambio', () => {
    expect(planIntercambioCupo(entra(), sale(), ACTOR, AHORA, '')).toBeNull()
    expect(planIntercambioCupo(entra(), sale(), ACTOR, AHORA, '   ')).toBeNull()
  })

  it('RECHAZO: sin actor', () => {
    expect(planIntercambioCupo(entra(), sale(), { uid: '' }, AHORA, 'x')).toBeNull()
  })

  it('RECHAZO: intercambiar una consigo misma', () => {
    const a = entra()
    expect(planIntercambioCupo(a, a, ACTOR, AHORA, 'x')).toBeNull()
  })

  it('RECHAZO: alguna de las dos no está activa', () => {
    const cerrada = conCierre(1, { id: 'cerrada', estado: 'adjudicada', activa: false })
    expect(planIntercambioCupo(entra(), cerrada, ACTOR, AHORA, 'x')).toBeNull()
    expect(planIntercambioCupo(cerrada, sale(), ACTOR, AHORA, 'x')).toBeNull()
  })

  it('RECHAZO: sacar una que el semáforo ya frena no libera cupo', () => {
    const roja = conCierre(1, { id: 'roja', semaforo: 'rojo' })
    expect(planIntercambioCupo(entra(), roja, ACTOR, AHORA, 'x')).toBeNull()
  })

  it('el intercambio SE REFLEJA en el reparto siguiente', () => {
    const e = entra(), s = sale()
    const p = planIntercambioCupo(e, s, ACTOR, AHORA, 'motivo')!
    const despues = [
      { ...e, ...p.entra.patch } as LicitacionConId,
      { ...s, ...p.sale.patch } as LicitacionConId,
    ]
    const r = repartirPorCapacidad(despues, 1)
    expect(r.dentro.map(x => x.id)).toEqual(['entra'])
    expect(r.fuera.map(x => x.id)).toEqual(['sale'])
  })
})

describe('patchLiberarCupo', () => {
  it('vuelve al orden por fecha de cierre', () => {
    const p = patchLiberarCupo(ACTOR, AHORA)
    expect(p!.capacidad_manual).toBeNull()
    expect(p!.actualizado_por).toBe('uid-karen')
  })

  it('RECHAZO: sin actor', () => {
    expect(patchLiberarCupo({ uid: '' }, AHORA)).toBeNull()
  })
})

describe('coincideBusqueda / contarSecciones', () => {
  it('busca por número, objeto, entidad y consecutivo', () => {
    const l = lic({
      numero_proceso: 'MC-DNP-004-2026', objeto: 'Mantenimiento locativo',
      consecutivo: 'LIC-2026-0007',
      entidad: { nombre: 'Planeación Nacional', nit: '', orden: '', departamento: '', ciudad: 'Bogotá' },
    })
    for (const q of ['dnp', 'locativo', 'planeación', 'LIC-2026', 'bogotá']) {
      expect(coincideBusqueda(l, q), q).toBe(true)
    }
    expect(coincideBusqueda(l, 'armada')).toBe(false)
  })

  it('la búsqueda vacía no filtra', () => {
    expect(coincideBusqueda(lic(), '   ')).toBe(true)
  })

  it('los conteos cubren TODAS las secciones, incluida la que no se pinta', () => {
    const c = contarSecciones([
      lic({ estado: 'en_evaluacion' }),
      lic({
        estado: 'detectada',
        radar: { senal: 'texto_coincide', terminos: ['redes'], vocabulario_version: 'v1.0', corrida: 'c1', fase: null, fases_previas: [], portafolio: null, origen_fecha: 'publicacion' },
      }),
      lic({ estado: 'manifestada', migrado: true }),
      lic({ estado: 'descartada', motivo_descarte: 'SORTEO', activa: false }),
      lic({ estado: 'perdida', activa: false }),
      lic({ estado: 'adjudicada', activa: false }),
      // Entró por pista secundaria: cuenta en el RADAR, con los demás.
      lic({
        estado: 'detectada',
        radar: { senal: 'codigo_en_secundarios', terminos: ['adecuacion'], vocabulario_version: 'v1.0', corrida: 'c1', fase: null, fases_previas: [], portafolio: null, origen_fecha: 'publicacion' },
      }),
      // Histórica DESCARTADA: antes contaba en Descartadas; ahora, fuera.
      lic({ estado: 'descartada', motivo_descarte: 'SORTEO', activa: false, migrado: true }),
    ])
    expect(c).toEqual({
      radar: 2, activas: 1, descartadas: 1, cerradas: 2, fuera_de_bandeja: 2,
      vencidas: 0, canceladas: 0,
    })
    // LA PROPIEDAD QUE IMPORTA: no se pierde ni un documento al sacar lo
    // anterior al panel — la suma de las secciones es el total que entró.
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(8)
  })
})

/**
 * CANCELADOS EN SECOP (27-dic-2026). Medido contra producción: 16 procesos
 * aparecían cancelados en la fuente y el Radar los seguía mostrando como
 * trabajables. Salen de la cola y quedan consultables.
 */
describe('lo que la entidad canceló sale de los trabajables', () => {
  const delRadar = {
    senal: 'texto_coincide' as const, terminos: ['redes'], vocabulario_version: 'v1.0',
    corrida: 'c1', fase: null, fases_previas: [], portafolio: null,
    origen_fecha: 'publicacion' as const,
  }

  it('CLAVE: un detectada del radar que la fuente canceló sale del Radar', () => {
    const l = lic({ estado: 'detectada', radar: delRadar, estado_fuente: 'cancelado' })
    expect(seccionDe(l, '2026-12-28')).toBe('canceladas')
  })

  it('suspendido sale igual: la fuente lo detuvo', () => {
    const l = lic({ estado: 'detectada', radar: delRadar, estado_fuente: 'suspendido' })
    expect(seccionDe(l, '2026-12-28')).toBe('canceladas')
  })

  it('y manda sobre «se vencieron»: explica mejor por qué salió', () => {
    const l = lic({
      estado: 'detectada', radar: delRadar, estado_fuente: 'cancelado',
      cronograma: {
        publicacion: null, manifestacion: null, sorteo: null, adjudicacion: null,
        cierre: ts(Date.parse('2026-11-01T00:00:00Z')),
      },
    })
    expect(seccionDe(l, '2026-12-28')).toBe('canceladas')
  })

  it('lo que la fuente NO detuvo sigue en el Radar', () => {
    const l = lic({ estado: 'detectada', radar: delRadar, estado_fuente: 'abierto' })
    expect(seccionDe(l, '2026-12-28')).toBe('radar')
  })

  it('CLAVE: a uno que ya es de alguien no se lo saca de su sección', () => {
    // Que la entidad cancele no borra que NEG lo está preparando: eso se avisa
    // (ver `avisosDeLaFuente`), no se mueve de sitio.
    const l = lic({ estado: 'en_preparacion', radar: delRadar, estado_fuente: 'cancelado' })
    expect(seccionDe(l, '2026-12-28')).toBe('activas')
  })

  it('ni a uno descartado, que ya estaba fuera', () => {
    const l = lic({
      estado: 'descartada', motivo_descarte: 'SORTEO', activa: false,
      radar: delRadar, estado_fuente: 'cancelado',
    })
    expect(seccionDe(l, '2026-12-28')).toBe('descartadas')
  })

  it('la frase dice «visto el», porque es lo que se sabe', () => {
    expect(fraseCanceladoEnSecop({
      estado_fuente: 'cancelado', estado_fuente_visto_en: '2026-12-28',
    })).toBe('Cancelado en SECOP · visto el 28 de diciembre de 2026')
    expect(fraseCanceladoEnSecop({
      estado_fuente: 'suspendido', estado_fuente_visto_en: '2026-12-28',
    })).toBe('Suspendido en SECOP · visto el 28 de diciembre de 2026')
  })

  it('sin fecha guardada, la frase va sin fecha y no dice «undefined»', () => {
    expect(fraseCanceladoEnSecop({ estado_fuente: 'cancelado' })).toBe('Cancelado en SECOP')
  })

  it('y de lo que no está detenido no dice nada', () => {
    expect(fraseCanceladoEnSecop({ estado_fuente: 'abierto' })).toBe('')
    expect(fraseCanceladoEnSecop({})).toBe('')
  })

  it('CLAVE: los avisos sin atender NO se filtran por asignación', () => {
    // «Aviso visible y a gerencia»: gerencia no tiene procesos asignados, así
    // que filtrar por responsable la dejaría sin ver nada.
    const av = (visto: string, atendido: string | null = null) => ({
      clase: 'cierre_movido' as const, texto: `movió ${visto}`,
      visto_el: visto, atendido_por: atendido, atendido_en: null,
    })
    const l = conAvisosSinAtender([
      lic({ id: 'sin', responsable_uid: 'otro' }),
      lic({ id: 'viejo', responsable_uid: 'otro', avisos_fuente: [av('2026-12-20')] }),
      lic({ id: 'nuevo', avisos_fuente: [av('2026-12-28')] }),
      lic({ id: 'atendido', avisos_fuente: [av('2026-12-27', 'uid-karen')] }),
    ])
    // El más reciente primero; el atendido y el que no tiene avisos quedan fuera.
    expect(l.map(x => x.licitacion.id)).toEqual(['nuevo', 'viejo'])
    expect(l[0].avisos).toHaveLength(1)
  })
})

describe('lo anterior al panel sale de TODAS las pestañas (26-dic-2026)', () => {
  it('una historica sin desenlace no sale en ninguna pestaña', () => {
    // Medido: Activas tenia 39 documentos y 38 eran del registro historico.
    // Karen abria su cola de trabajo y 38 de 39 cosas no eran trabajo. Primero
    // se apartaron en su propia pestaña; ahora salen de la bandeja entera.
    for (const e of ['manifestada', 'presentada', 'en_preparacion', 'detectada'] as const) {
      expect(seccionDe({ estado: e, migrado: true }), e).toBe('fuera_de_bandeja')
    }
  })

  it('EL CAMBIO DE ORDEN: tampoco en Cerradas ni en Descartadas', () => {
    // Esto es exactamente lo que se invirtio. Antes el desenlace conocido
    // ganaba sobre el origen, asi que una historica `perdida` caia en Cerradas
    // y una `descartada` en Descartadas. Ahora `migrado` se evalua PRIMERO.
    // Consecuencia medida y aceptada: Cerradas arranca VACIA, porque lo
    // cerrado que habia era justamente historico.
    expect(seccionDe({ estado: 'perdida', migrado: true })).toBe('fuera_de_bandeja')
    expect(seccionDe({ estado: 'adjudicada', migrado: true })).toBe('fuera_de_bandeja')
    expect(seccionDe({ estado: 'descartada', migrado: true })).toBe('fuera_de_bandeja')
  })

  it('`fuera_de_bandeja` NO es una pestaña: no se pinta', () => {
    // Existe como valor de `seccionDe` para que el conteo siga siendo total.
    // Si alguien lo mete en SECCIONES_BANDEJA, vuelve a aparecer en pantalla.
    expect(SECCIONES_BANDEJA).not.toContain('fuera_de_bandeja')
    expect(SECCIONES_BANDEJA).toHaveLength(4)
  })

  it('CLAVE: el trabajo real de Karen NO se mueve', () => {
    // La alternativa descartada era filtrar por «cierre ya paso». Eso habria
    // sacado de Activas una licitacion que Karen presento y cuyo plazo vencio
    // — que es exactamente donde espera el resultado para registrarlo.
    // Esconderla seria peor que el problema que se arregla.
    for (const e of ['manifestada', 'presentada', 'en_preparacion'] as const) {
      expect(seccionDe({ estado: e }), e).toBe('activas')
      expect(seccionDe({ estado: e, migrado: false }), e).toBe('activas')
    }
  })

  it('una del RADAR migrada no existe en produccion, y si existiera queda fuera', () => {
    // Guarda de orden, AL REVES que antes: `migrado` se evalua PRIMERO, asi
    // que ni un documento del radar entra a la bandeja si viene del Excel.
    // Verificado en produccion el 26-dic: los 372 migrados no son del radar
    // (las 489 no migradas cubren radar, activas y descartadas completas), asi
    // que este caso no mueve ningun documento real — es la guarda, no un
    // cambio de comportamiento en vivo.
    const l = {
      estado: 'detectada' as const,
      migrado: true,
      radar: {
        senal: 'texto_coincide' as const, terminos: ['x'], vocabulario_version: 'v1.1',
        corrida: 'c1', fase: null, fases_previas: [], portafolio: null,
        origen_fecha: 'publicacion' as const,
      },
    }
    expect(seccionDe(l)).toBe('fuera_de_bandeja')
  })

  it('la pestaña «Del registro anterior» ya no existe', () => {
    expect(Object.keys(SECCION_LABEL)).not.toContain('registro_anterior')
    expect(SECCIONES_BANDEJA).toEqual(['radar', 'activas', 'descartadas', 'cerradas'])
  })

  it('NADA SE BORRA: la marca sigue siendo lo unico que los aparta', () => {
    // El dato no se toca. El mismo documento sin la marca es trabajo normal.
    const h = { estado: 'manifestada' as const }
    expect(seccionDe({ ...h, migrado: true })).toBe('fuera_de_bandeja')
    expect(seccionDe({ ...h, migrado: false })).toBe('activas')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// LA ASIGNACIÓN ES PRIORIDAD, NO REPARTO (26-dic-2026)
//
// Pedro revisa procesos para ayudar a Karen; si admite uno, se lo pasa como
// PRIORITARIO. Hoy todos los procesos son de Karen, asignados o no. Lo que
// estas pruebas fijan es que priorizar no esconde nada: reordena.
// ─────────────────────────────────────────────────────────────────────────────
describe('repartirPorPrioridad', () => {
  const REG = { por: 'uid-pedro', por_nombre: 'Pedro', en: AHORA }
  const mio = (id: string, cierre: number | null = null) => lic({
    id, responsable_uid: 'uid-karen', asignacion_registro: REG,
    cronograma: { publicacion: null, manifestacion: null, sorteo: null, adjudicacion: null,
      cierre: cierre === null ? null : ts(cierre) },
  })
  const ajeno = (id: string) => lic({ id, responsable_uid: 'otro', asignacion_registro: REG })
  const suelto = (id: string) => lic({ id, responsable_uid: 'uid-karen', asignacion_registro: null })

  it('lo asignado a quien mira va ARRIBA, cierre mas proximo primero', () => {
    const r = repartirPorPrioridad(
      [suelto('a'), mio('tarde', 9_000_000), ajeno('b'), mio('pronto', 2_000_000)],
      'uid-karen',
    )
    expect(r.prioritarios.map(l => l.id)).toEqual(['pronto', 'tarde'])
  })

  it('EL RESTO CONSERVA SU ORDEN: quien llama ya lo decidio', () => {
    // Capacidad de la semana, los tres grupos del radar, el orden por cierre:
    // todos son criterios que esto NO puede pisar. Solo saca los prioritarios.
    const r = repartirPorPrioridad([suelto('a'), mio('p'), ajeno('b'), suelto('c')], 'uid-karen')
    expect(r.resto.map(l => l.id)).toEqual(['a', 'b', 'c'])
  })

  it('NO SE PIERDE NI SE DUPLICA NADA: prioritarios + resto = lo que entro', () => {
    // La propiedad que separa un ORDEN de un filtro.
    const entrada = [suelto('a'), mio('p'), ajeno('b'), mio('q'), suelto('c')]
    const r = repartirPorPrioridad(entrada, 'uid-karen')
    expect(r.prioritarios.length + r.resto.length).toBe(entrada.length)
    expect([...r.prioritarios, ...r.resto].map(l => l.id).sort())
      .toEqual(entrada.map(l => l.id).sort())
  })

  it('sin uid no hay nada que priorizar, y la lista queda intacta', () => {
    const entrada = [mio('p'), suelto('a')]
    for (const uid of [undefined, '']) {
      const r = repartirPorPrioridad(entrada, uid)
      expect(r.prioritarios).toEqual([])
      expect(r.resto.map(l => l.id)).toEqual(['p', 'a'])
    }
  })

  it('CLAVE: un historico NO es prioridad de nadie', () => {
    // El `responsable_uid` de un migrado es el uid de quien corrio la
    // importacion. Sin esta guarda, 372 procesos que nadie priorizo irian
    // arriba — y el que Pedro si priorizo quedaria enterrado entre ellos.
    const historico = lic({ id: 'h', responsable_uid: 'uid-karen', asignacion_registro: null, migrado: true })
    expect(esPrioritarioPara(historico, 'uid-karen')).toBe(false)
    expect(repartirPorPrioridad([historico], 'uid-karen').prioritarios).toEqual([])
  })

  it('esPrioritarioPara es RELATIVO a quien mira', () => {
    const l = mio('p')
    expect(esPrioritarioPara(l, 'uid-karen')).toBe(true)
    // Para Pedro, que lo asigno, no es SU prioridad: es la de Karen.
    expect(esPrioritarioPara(l, 'uid-pedro')).toBe(false)
  })

  it('la marca dice PRIORIDAD y de quien vino', () => {
    expect(TEXTO_ASIGNACION.chip_prioritario).toBe('Prioritario')
    expect(TEXTO_ASIGNACION.grupo_prioritarios.toLowerCase()).toContain('prioritario')
  })
})

describe('SEMAFORO_CHIP — manual de marca', () => {
  it('cubre los tres estados y no usa azul', () => {
    const clases = Object.values(SEMAFORO_CHIP).join(' ')
    expect(Object.keys(SEMAFORO_CHIP).sort()).toEqual(['amarillo', 'rojo', 'verde'])
    expect(clases).not.toMatch(/blue|indigo|sky|cyan/)
  })
})

// ── Sub-bloque 4: la cola del radar ────────────────────────────────────────

const delRadar = (
  origen_fecha: OrigenFecha, dias: number | null, extra?: Partial<Licitacion> & { id?: string },
) => {
  const radar = {
    senal: 'texto_coincide' as const, terminos: ['redes'],
    vocabulario_version: 'v1.0', corrida: 'c1', fase: null, fases_previas: [], portafolio: null, origen_fecha,
  }
  return dias === null
    ? lic({ ...extra, estado: 'detectada', radar })
    : conCierre(dias, { ...extra, estado: 'detectada', radar })
}

const conCierreIso = (iso: string, extra?: Partial<Licitacion> & { id?: string }) => {
  const d = new Date(`${iso}T12:00:00`)
  return lic({
    ...extra,
    estado: 'detectada',
    radar: extra?.radar ?? {
      senal: 'texto_coincide', terminos: ['redes'],
      vocabulario_version: 'v1.0', corrida: 'c1', fase: null, fases_previas: [], portafolio: null, origen_fecha: 'publicacion',
    },
    cronograma: {
      publicacion: null, manifestacion: null, sorteo: null, adjudicacion: null,
      cierre: { toMillis: () => d.getTime(), toDate: () => d } as unknown as Timestamp,
    },
  })
}

describe('sinFechaEnElOrigen', () => {
  it('es true solo cuando el origen no dio ninguna fecha', () => {
    expect(sinFechaEnElOrigen(delRadar('ninguna', null))).toBe(true)
    expect(sinFechaEnElOrigen(delRadar('publicacion', 3))).toBe(false)
    expect(sinFechaEnElOrigen(delRadar('recepcion_de_ofertas', 3))).toBe(false)
  })

  it('lo tecleado a mano no tiene origen de fecha: false, no "sin fecha"', () => {
    expect(sinFechaEnElOrigen(lic({ radar: null }))).toBe(false)
  })

  it('un histórico sin el campo tampoco: la ausencia no es "ninguna"', () => {
    const historico = lic()
    delete (historico as { radar?: unknown }).radar
    expect(sinFechaEnElOrigen(historico)).toBe(false)
  })
})

const HOY = '2026-11-12'
const HU = 4   // horas útiles al día, el valor real de `configuracion/licitaciones`

/** Una del radar con su fase y su historia de fases. */
const conFase = (
  iso: string, mod: 'minima_cuantia' | 'menor_cuantia',
  fase: string | null, previas: string[], extra?: Partial<Licitacion> & { id?: string },
) => conCierreIso(iso, {
  ...extra,
  modalidad: mod,
  radar: {
    senal: 'texto_coincide', terminos: ['redes'], vocabulario_version: 'v1.0',
    corrida: 'c1', fase, fases_previas: previas, portafolio: 'CO1.BDOS.1',
    origen_fecha: 'publicacion',
  },
})

describe('manifestacionCerrada', () => {
  it('menor cuantía en fase de oferta que PASÓ por manifestación: cerró', () => {
    expect(manifestacionCerrada(conFase('2026-11-20', 'menor_cuantia',
      'Presentación de oferta', ['Manifestación de interés (Menor Cuantía)']))).toBe(true)
  })

  it('TODAVÍA en manifestación: la puerta sigue abierta', () => {
    expect(manifestacionCerrada(conFase('2026-11-20', 'menor_cuantia',
      'Manifestación de interés (Menor Cuantía)', []))).toBe(false)
  })

  it('EL CASO QUE EXIGE `fases_previas`: menor cuantía SIN manifestación', () => {
    // `Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes` también
    // mapea a `menor_cuantia` (4.817 procesos). Mirar solo la modalidad
    // marcaría mal a todos esos.
    expect(manifestacionCerrada(conFase('2026-11-20', 'menor_cuantia',
      'Presentación de oferta', []))).toBe(false)
  })

  it('una mínima cuantía está siempre en fase de oferta y nunca tuvo puerta', () => {
    expect(manifestacionCerrada(conFase('2026-11-20', 'minima_cuantia',
      'Presentación de oferta', []))).toBe(false)
  })

  it('un documento viejo sin `fases_previas` no rompe ni marca de más', () => {
    const vieja = conFase('2026-11-20', 'menor_cuantia', 'Presentación de oferta', [])
    delete (vieja.radar as unknown as Record<string, unknown>).fases_previas
    expect(manifestacionCerrada(vieja)).toBe(false)
  })

  it('lo tecleado a mano no tiene fase', () => {
    expect(manifestacionCerrada(lic({ radar: null }))).toBe(false)
  })
})

describe('porQueNoAlcanza', () => {
  it('el plazo pasado gana sobre todo lo demás', () => {
    const l = conFase('2026-11-10', 'menor_cuantia',
      'Presentación de oferta', ['Manifestación de interés (Menor Cuantía)'])
    expect(porQueNoAlcanza(l, HOY, HU)?.motivo).toBe('plazo_vencido')
  })

  // 15 (8-dic-2026) · Estas dos pruebas fijaban el motivo
  // `manifestacion_cerrada`, que sacaba la fila de la cola por una INFERENCIA.
  // La decisión de Giovanny del 7-dic-2026 lo eliminó. Se reescriben para
  // fijar lo contrario, que es lo que hay que proteger ahora.
  it('el paso a fase de oferta YA NO saca la fila de la cola', () => {
    // El caso EXACTO que motivaba el bloque: cierre 2026-11-30 con HOY
    // 2026-11-12, o sea 18 días por delante, y la puerta PUDO haberse cerrado
    // antes. Antes eso bastaba para apartarla con motivo
    // `manifestacion_cerrada`; ahora no hay ninguna razón, y `null` es
    // justamente la afirmación fuerte: la conjetura sola no aparta nada.
    const l = conFase('2026-11-30', 'menor_cuantia',
      'Presentación de oferta', ['Manifestación de interés (Menor Cuantía)'])
    expect(porQueNoAlcanza(l, HOY, HU)).toBeNull()
  })

  it('lo que SÍ la aparta sigue siendo el dato duro: el plazo vencido', () => {
    // La contracara, para que la prueba de arriba no se lea como «ya nada
    // aparta filas». El cierre pasado es dato, no inferencia.
    const l = conFase('2026-11-05', 'menor_cuantia',
      'Presentación de oferta', ['Manifestación de interés (Menor Cuantía)'])
    expect(porQueNoAlcanza(l, HOY, HU)?.motivo).toBe('plazo_vencido')
  })

  it('ninguna razón de `porQueNoAlcanza` afirma ya que la manifestación cerró', () => {
    // El cuidado del texto original sigue valiendo, y más fuerte: el dato
    // sostiene «pasó a fase de oferta» (hecho del origen) y NO sostiene
    // «cerró» (inferencia del flujo normativo). Antes eso se resolvía
    // redactando con cuidado una frase que igual apartaba la fila; ahora la
    // fila no se aparta y la frase no existe. La prueba cubre las dos razones
    // que quedan, para que nadie reintroduzca la afirmación por otro lado.
    const vencida = conFase('2026-11-30', 'menor_cuantia',
      'Presentación de oferta', ['Manifestación de interés (Menor Cuantía)'])
    const apretada = conFase('2026-12-06', 'menor_cuantia',
      'Presentación de oferta', ['Manifestación de interés (Menor Cuantía)'])
    for (const l of [vencida, apretada]) {
      const frase = porQueNoAlcanza(l, '2026-12-05', HU)?.frase ?? ''
      expect(frase).not.toMatch(/ya cerró|no se puede presentar|manifestación/i)
    }
  })

  it('cierra HOY: no está vencida y no da tiempo', () => {
    // Medido sobre la cola real: 5 de 23 estaban así. No son vencidas —la
    // distinción del día civil— y son igual de intrabajables.
    const r = porQueNoAlcanza(conFase(HOY, 'minima_cuantia', 'Presentación de oferta', []), HOY, HU)
    expect(r?.motivo).toBe('ventana_insuficiente')
    expect(r?.frase).toBe('Plazo apretado: cierra hoy y hacen falta 1')
  })

  it('con tiempo de sobra devuelve null', () => {
    expect(porQueNoAlcanza(conFase('2026-11-30', 'minima_cuantia', 'Presentación de oferta', []), HOY, HU))
      .toBeNull()
  })

  it('EL UMBRAL NO SE INVENTA: sale de evaluarVentana y de las horas por modalidad', () => {
    // Con 4 horas útiles al día, una mínima (4 h) necesita 1 día hábil y una
    // menor (6 h) necesita 2. Mañana (13-nov, viernes) es 1 día hábil.
    const manana = '2026-11-13'
    expect(porQueNoAlcanza(conFase(manana, 'minima_cuantia', null, []), HOY, HU)).toBeNull()
    expect(porQueNoAlcanza(conFase(manana, 'menor_cuantia', null, []), HOY, HU)?.motivo)
      .toBe('ventana_insuficiente')
  })
})

describe('repartirRadar', () => {
  it('reparte en los tres grupos y en ese orden', () => {
    const sinFecha = delRadar('ninguna', null, { id: 'sin-fecha' })
    const vigente = conFase('2026-11-30', 'minima_cuantia', null, [], { id: 'vigente' })
    const muerta = conFase('2026-11-05', 'minima_cuantia', null, [], { id: 'muerta' })
    const r = repartirRadar([muerta, vigente, sinFecha], HOY, HU)
    expect(r.sinFecha.map(l => l.id)).toEqual(['sin-fecha'])
    expect(r.vigentes.map(l => l.id)).toEqual(['vigente'])
    expect(r.noAlcanza.map(x => x.l.id)).toEqual(['muerta'])
  })

  it('EL REPARTO MEDIDO: 2 vencidas + 5 que cierran hoy = 7 abajo', () => {
    // La forma exacta de la cola real del 12-nov-2026.
    const docs = [
      ...Array.from({ length: 2 }, (_, i) => conFase('2026-11-10', 'minima_cuantia', null, [], { id: `venc-${i}` })),
      ...Array.from({ length: 5 }, (_, i) => conFase(HOY, 'minima_cuantia', null, [], { id: `hoy-${i}` })),
      ...Array.from({ length: 16 }, (_, i) => conFase('2026-11-24', 'minima_cuantia', null, [], { id: `viva-${i}` })),
    ]
    const r = repartirRadar(docs, HOY, HU)
    expect(r.noAlcanza).toHaveLength(7)
    expect(r.vigentes).toHaveLength(16)
    const motivos = r.noAlcanza.map(x => x.porque.motivo)
    expect(motivos.filter(m => m === 'plazo_vencido')).toHaveLength(2)
    expect(motivos.filter(m => m === 'ventana_insuficiente')).toHaveLength(5)
  })

  it('las SIN FECHA van arriba y jamás caen abajo', () => {
    const rara = conCierreIso('2026-01-01', {
      id: 'rara',
      radar: {
        senal: 'texto_coincide' as const, terminos: ['redes'], vocabulario_version: 'v1.0',
        corrida: 'c1', fase: null, fases_previas: [], portafolio: null,
        origen_fecha: 'ninguna' as const,
      },
    })
    const r = repartirRadar([rara], HOY, HU)
    expect(r.sinFecha.map(l => l.id)).toEqual(['rara'])
    expect(r.noAlcanza).toHaveLength(0)
  })

  it('con la lista vacía devuelve TODOS los grupos vacíos, no undefined', () => {
    // La forma exacta, a propósito: si mañana se agrega un grupo al reparto y
    // la pantalla no lo pinta, esta prueba es la que avisa. Por eso no se
    // relaja a `objectContaining`.
    // 15 (8-dic-2026): `llegaronTarde` salió del reparto. La forma sigue
    // siendo exacta a propósito, así que esta prueba es también la que avisa
    // si alguien lo reintroduce sin pintarlo.
    expect(repartirRadar([], HOY, HU)).toEqual({
      sinFecha: [], vigentes: [], porVerificar: [], sobreCapacidad: [], noAlcanza: [], revisionGerencia: [],
      proximos: [], proximosSalieron: [], sigueAbierto: [],
    })
  })
})

// ── Lo que dice la fuente (4-dic-2026) ─────────────────────────────────────

describe('lecturaDeLaFuente — la fuente se refleja, la decisión humana no se pisa', () => {
  const con = (estado: Licitacion['estado'], fuente?: Licitacion['estado_fuente']) =>
    lic({ estado, ...(fuente === undefined ? {} : { estado_fuente: fuente }) })

  it('sin dato no dice nada, y «sin dato» no es «vigente»', () => {
    // Los documentos de producción anteriores al 4-dic-2026 no traen el campo.
    const viejo = lecturaDeLaFuente(con('detectada'))
    expect(viejo.fuente).toBeNull()
    expect(viejo.detenido).toBe(false)
    expect(viejo.frase).toBe('')
    expect(viejo.destino_propuesto).toBeNull()
    // Y lo mismo si el origen trajo algo fuera del vocabulario.
    expect(lecturaDeLaFuente(con('detectada', null)).detenido).toBe(false)
  })

  it('un estado normal de la fuente no ensucia la fila', () => {
    for (const e of ['seleccionado', 'publicado', 'evaluacion', 'abierto'] as const) {
      const r = lecturaDeLaFuente(con('detectada', e))
      expect(r.detenido, e).toBe(false)
      expect(r.frase, e).toBe('')
    }
  })

  it('CANCELADO sobre una recién detectada: se propone descartarla', () => {
    const r = lecturaDeLaFuente(con('detectada', 'cancelado'))
    expect(r.detenido).toBe(true)
    expect(r.decidido_por_persona).toBe(false)
    expect(r.destino_propuesto).toBe('descartada')
    expect(r.frase).toMatch(/canceló el proceso/)
    // Y la propuesta es una transición LEGAL: si alguien cambia la máquina de
    // estados y rompe esto, el test cae acá y no en producción.
    expect(puedeTransicionarLicitacion('detectada', 'descartada')).toBe(true)
  })

  it('SUSPENDIDO cuenta como detenido, aunque no sea cancelado', () => {
    const r = lecturaDeLaFuente(con('detectada', 'suspendido'))
    expect(r.detenido).toBe(true)
    expect(r.frase).toMatch(/suspendió el proceso/)
  })

  it('NUNCA PROPONE NADA SOBRE UNA DECISIÓN HUMANA — solo anota', () => {
    // El corazón de la corrección. `detectada` es el único estado que escribe
    // el radar; todos los demás los puso una persona.
    const humanos = ESTADOS_LICITACION.filter(e => e !== 'detectada')
    expect(humanos.length).toBe(ESTADOS_LICITACION.length - 1)
    for (const e of humanos) {
      const r = lecturaDeLaFuente(con(e, 'cancelado'))
      expect(r.detenido, e).toBe(true)
      expect(r.decidido_por_persona, e).toBe(true)
      expect(r.destino_propuesto, e).toBeNull()
      expect(r.frase, e).toMatch(/tu decisión se queda como está/)
    }
  })

  it('el texto de pantalla no acusa a nadie', () => {
    for (const e of ESTADOS_LICITACION) {
      const f = lecturaDeLaFuente(con(e, 'cancelado')).frase
      expect(f, e).not.toMatch(/incumpl|error|mal|culpa|olvid/i)
    }
  })

  it('cada estado de la fuente tiene su frase definida, incluso vacía', () => {
    // Si mañana aparece un décimo valor en SECOP, el `Record` obliga a
    // decidir qué dice la pantalla en vez de mostrar `undefined`.
    for (const e of ESTADOS_FUENTE_SECOP) {
      expect(typeof FRASE_FUENTE[e], e).toBe('string')
    }
    // Y los detenidos son exactamente los que tienen frase.
    const conFrase = ESTADOS_FUENTE_SECOP.filter(e => FRASE_FUENTE[e] !== '')
    expect([...conFrase].sort()).toEqual([...ESTADOS_FUENTE_DETENIDOS].sort())
  })
})

// ── Zona principal primero (4-dic-2026) ────────────────────────────────────

describe('zona principal primero en la cola del radar', () => {
  const enDepto = (depto: string, cierre: string, id: string) =>
    conFase(cierre, 'minima_cuantia', null, [], {
      id,
      entidad: { nombre: 'Entidad', nit: '', orden: '', departamento: depto, ciudad: '' },
    })

  it('fueraDeZonaPrincipal distingue los cuatro departamentos del radar', () => {
    expect(fueraDeZonaPrincipal(enDepto('Distrito Capital de Bogotá', '2026-11-30', 'a'))).toBe(false)
    expect(fueraDeZonaPrincipal(enDepto('Cundinamarca', '2026-11-30', 'b'))).toBe(false)
    expect(fueraDeZonaPrincipal(enDepto('Boyacá', '2026-11-30', 'c'))).toBe(true)
    expect(fueraDeZonaPrincipal(enDepto('Antioquia', '2026-11-30', 'd'))).toBe(true)
  })

  it('un departamento VACÍO no se acusa de estar fuera de zona', () => {
    // El dato no dice nada; inventarle una etiqueta sería afirmar algo que
    // no se sabe. Y es el caso por defecto de casi toda la colección vieja.
    expect(fueraDeZonaPrincipal(enDepto('', '2026-11-30', 'x'))).toBe(false)
    expect(fueraDeZonaPrincipal(enDepto('   ', '2026-11-30', 'y'))).toBe(false)
  })

  it('Bogotá va antes que Boyacá aunque Boyacá cierre primero', () => {
    const boyaca = enDepto('Boyacá', '2026-11-20', 'boyaca-cierra-antes')
    const bogota = enDepto('Distrito Capital de Bogotá', '2026-11-30', 'bogota-cierra-despues')
    const r = repartirRadar([boyaca, bogota], HOY, HU)
    expect(r.vigentes.map(l => l.id))
      .toEqual(['bogota-cierra-despues', 'boyaca-cierra-antes'])
  })

  it('dentro de cada mitad sigue mandando la fecha de cierre', () => {
    const docs = [
      enDepto('Antioquia', '2026-11-20', 'fuera-pronto'),
      enDepto('Cundinamarca', '2026-12-05', 'dentro-tarde'),
      enDepto('Boyacá', '2026-12-10', 'fuera-tarde'),
      enDepto('Distrito Capital de Bogotá', '2026-11-25', 'dentro-pronto'),
    ]
    expect(repartirRadar(docs, HOY, HU).vigentes.map(l => l.id)).toEqual([
      'dentro-pronto', 'dentro-tarde', 'fuera-pronto', 'fuera-tarde',
    ])
  })

  it('las que ya no alcanzan también ordenan por zona, y el desempate sigue al revés', () => {
    const docs = [
      enDepto('Boyacá', '2026-11-05', 'fuera-vieja'),
      enDepto('Distrito Capital de Bogotá', '2026-11-05', 'dentro-vieja'),
      enDepto('Cundinamarca', '2026-11-10', 'dentro-reciente'),
    ]
    const r = repartirRadar(docs, HOY, HU)
    // Dentro primero y, entre las de dentro, la más reciente arriba.
    expect(r.noAlcanza.map(x => x.l.id))
      .toEqual(['dentro-reciente', 'dentro-vieja', 'fuera-vieja'])
  })

  it('EL CUPO DE LA SEMANA NO SE REORDENA POR TERRITORIO', () => {
    // La decisión que la etiqueta no debe contaminar: un proceso de Tunja que
    // cierra mañana no puede caer fuera del cupo para que entre uno de Bogotá
    // que cierra en tres semanas. `repartirPorCapacidad` ordena por cierre.
    const tunja = enDepto('Boyacá', '2026-11-13', 'tunja-manana')
    const bogota = enDepto('Distrito Capital de Bogotá', '2026-12-04', 'bogota-en-tres-semanas')
    const r = repartirPorCapacidad([bogota, tunja], 1)
    expect(r.dentro.map(l => l.id)).toEqual(['tunja-manana'])
    expect(r.fuera.map(l => l.id)).toEqual(['bogota-en-tres-semanas'])
  })

  it('el comparador es estable y simétrico en los dos sentidos', () => {
    const dentro = enDepto('Cundinamarca', '2026-12-01', 'dentro')
    const fuera = enDepto('Antioquia', '2026-11-20', 'fuera')
    expect(ordenarZonaPrincipalPrimero(dentro, fuera)).toBeLessThan(0)
    expect(ordenarZonaPrincipalPrimero(fuera, dentro)).toBeGreaterThan(0)
    expect(ordenarZonaPrincipalPrimero(dentro, dentro)).toBe(0)
  })

  it('la etiqueta es una constante, no un literal repetido por la UI', () => {
    expect(ETIQUETA_FUERA_DE_ZONA).toBe('fuera de zona principal')
    // Nunca «incumplimiento», nunca «descartar»: la fila se muestra, no se
    // penaliza.
    expect(ETIQUETA_FUERA_DE_ZONA).not.toMatch(/descart|incumpl|penaliz/i)
  })
})

describe('avisoAlFilo', () => {
  it('EL CASO MEDIDO: cierra mañana, 1 hábil y hace falta 1', () => {
    // Las cuatro mínimas de la cola real. Caben — exactamente. Se quedan
    // arriba, trabajables, y la fila dice en qué se mete quien la tome.
    const a = avisoAlFilo(conFase('2026-11-13', 'minima_cuantia', null, []), HOY, HU)
    expect(a).toMatch(/al filo/i)
    expect(a).toMatch(/habría que armarla hoy/)
  })

  it('con margen de sobra no avisa nada', () => {
    expect(avisoAlFilo(conFase('2026-11-30', 'minima_cuantia', null, []), HOY, HU)).toBeNull()
  })

  it('lo que YA no alcanza no es "al filo": tiene su propio grupo', () => {
    expect(avisoAlFilo(conFase('2026-11-10', 'minima_cuantia', null, []), HOY, HU)).toBeNull()
    expect(avisoAlFilo(conFase(HOY, 'minima_cuantia', null, []), HOY, HU)).toBeNull()
  })

  it('una menor cuantía al filo necesita DOS hábiles, no uno', () => {
    // 6 h de armado contra 4 h útiles al día. El umbral sale de la modalidad.
    //
    // El cierre se movió del lun 16 al mar 17-nov-2026 cuando
    // `diasHabilesEntre` aprendió los festivos (4-dic-2026): el 11 de
    // noviembre de 2026 cae MIÉRCOLES, así que la Ley Emiliani lo corre al
    // lunes siguiente, que era justo el 16. Con el cierre en festivo quedaba
    // 1 solo hábil y el caso dejaba de ser «al filo» para ser insuficiente,
    // que es otra prueba. Desde el mar 17 hay dos hábiles —vie 13 y mar 17,
    // porque el lun 16 no cuenta— y el caso vuelve a ser el que se quería
    // probar.
    expect(avisoAlFilo(conFase('2026-11-17', 'menor_cuantia', null, []), HOY, HU))
      .toMatch(/2 días hábiles y hacen falta 2/)
  })

  it('un festivo dentro de la ventana la acorta, y el aviso lo refleja', () => {
    // El mismo cierre de arriba, pero de mínima cuantía: necesita 1 hábil.
    // Del jue 12 al lun 16-nov-2026 hay dos días L-V (vie 13 y lun 16) y el
    // lunes es el 11-nov trasladado, así que queda 1. Antes del 4-dic-2026
    // este caso contaba 2 y no avisaba nada.
    expect(avisoAlFilo(conFase('2026-11-16', 'minima_cuantia', null, []), HOY, HU))
      .toMatch(/1 día hábil y hace falta 1/)
  })
})

describe('faltaFechaManifestacion', () => {
  it('pasó por manifestación y nadie anotó la fecha', () => {
    expect(faltaFechaManifestacion(conFase('2026-11-30', 'menor_cuantia',
      'Presentación de oferta', ['Manifestación de interés (Menor Cuantía)']))).toBe(true)
  })

  it('está EN manifestación y tampoco la tiene: también falta', () => {
    expect(faltaFechaManifestacion(conFase('2026-11-30', 'menor_cuantia',
      'Manifestación de interés (Menor Cuantía)', []))).toBe(true)
  })

  it('con la fecha anotada ya no falta', () => {
    const l = conFase('2026-11-30', 'menor_cuantia',
      'Manifestación de interés (Menor Cuantía)', [])
    const d = new Date('2026-11-20T12:00:00')
    l.cronograma = {
      ...l.cronograma,
      manifestacion: { toMillis: () => d.getTime(), toDate: () => d } as unknown as Timestamp,
    }
    expect(faltaFechaManifestacion(l)).toBe(false)
  })

  it('un proceso que nunca tuvo manifestación no la echa de menos', () => {
    expect(faltaFechaManifestacion(conFase('2026-11-30', 'minima_cuantia',
      'Presentación de oferta', []))).toBe(false)
    expect(faltaFechaManifestacion(lic({ radar: null }))).toBe(false)
  })
})

describe('la medición de capacidad', () => {
  const nacida = (cierre: string, nacio: string, id: string) => {
    const d = new Date(`${nacio}T12:00:00`)
    return conCierreIso(cierre, {
      id,
      creado_en: { toMillis: () => d.getTime(), toDate: () => d } as unknown as Timestamp,
    })
  }

  it('distingue la que nació muerta de la que murió esperando', () => {
    const ruido = nacida('2026-11-08', '2026-11-10', 'nacio-muerta')
    const perdida = nacida('2026-11-10', '2026-11-05', 'murio-esperando')
    expect(nacioVencida(ruido)).toBe(true)
    expect(vencioEsperando(ruido, HOY)).toBe(false)
    expect(nacioVencida(perdida)).toBe(false)
    expect(vencioEsperando(perdida, HOY)).toBe(true)
  })

  it('una que sigue viva no cuenta de ninguna de las dos formas', () => {
    const viva = nacida('2026-11-30', '2026-11-05', 'viva')
    expect(vencioEsperando(viva, HOY)).toBe(false)
    expect(nacioVencida(viva)).toBe(false)
  })

  it('cuenta las dos cosas por separado en la ventana', () => {
    const r = capacidadSemanal([
      nacida('2026-11-10', '2026-11-05', 'a'),
      nacida('2026-11-11', '2026-11-04', 'b'),
      nacida('2026-11-09', '2026-11-10', 'ruido'),
      nacida('2026-11-30', '2026-11-05', 'viva'),
    ], HOY, 7)
    expect(r.vencidas_esperando).toBe(2)
    expect(r.nacieron_vencidas).toBe(1)
    expect(r.dias).toBe(7)
  })

  it('lo que murió ANTES de la ventana no cuenta', () => {
    const r = capacidadSemanal([nacida('2026-10-01', '2026-09-01', 'vieja')], HOY, 7)
    expect(r.vencidas_esperando).toBe(0)
  })

  it('HOY la cifra es 0, y eso NO prueba nada todavía', () => {
    // La colección tiene un día: nada ha tenido tiempo de esperar. El 0 es la
    // ausencia de historia, no la ausencia del problema. Por eso la cifra se
    // DERIVA — dentro de una semana dice algo, y se puede mirar hacia atrás.
    const recién = [
      nacida('2026-11-10', '2026-11-12', 'x'),
      nacida('2026-11-11', '2026-11-12', 'y'),
    ]
    const r = capacidadSemanal(recién, HOY, 7)
    expect(r.vencidas_esperando).toBe(0)
    expect(r.nacieron_vencidas).toBe(2)
  })
})

describe('SENAL_CHIP — manual de marca', () => {
  it('cubre todas las señales que el tipo admite y no usa azul', () => {
    const senales = Object.keys(SENAL_LABEL) as SenalClasificacion[]
    for (const s of senales) expect(SENAL_CHIP[s], s).toBeTruthy()
    expect(Object.values(SENAL_CHIP).join(' ')).not.toMatch(/blue|indigo|sky|cyan/)
  })

  it('la señal que entró por evidencia con el texto en silencio se distingue', () => {
    // No es un detalle estético: es la fila donde `RUIDO_LEXICO` no aplica.
    expect(SENAL_CHIP.codigo_en_clase_sin_texto)
      .not.toBe(SENAL_CHIP.codigo_en_clase_con_texto)
  })
})

// ── El aviso de cobertura: el panel declara su propio retraso ────────────────

describe('avisoDeCobertura — DERIVADO, no escrito', () => {
  const ts = (iso: string) => ({ toDate: () => new Date(iso + 'T12:00:00Z') }) as never
  const delRadar = (pub: string | null) => ({
    id: 'd' + pub,
    cronograma: { publicacion: pub === null ? null : ts(pub) },
    radar: {
      senal: 'texto_coincide' as const, terminos: ['x'], vocabulario_version: 'v1.1',
      corrida: 'c1', fase: null, fases_previas: [], portafolio: null,
      origen_fecha: 'publicacion' as const,
    },
  }) as never

  it('dice hasta que dia llegan los datos abiertos, con la fecha real', () => {
    const a = avisoDeCobertura(
      [delRadar('2026-11-09'), delRadar('2026-11-12'), delRadar('2026-11-10')],
      '2026-11-14')
    expect(a?.texto).toBe('Datos abiertos al 12 de noviembre')
    expect(a?.atraso).toBeNull()
  })

  it('CLAVE: si el retraso baja, el texto lo dice SOLO', () => {
    // La razon de que sea derivado y no una constante. Una frase escrita a
    // mano envejece sin que nadie se entere, y un panel que afirma algo falso
    // sobre su propia cobertura es peor que uno que no dice nada.
    expect(avisoDeCobertura([delRadar('2026-11-12')], '2026-11-15')?.texto)
      .toContain('12 de noviembre')
    expect(avisoDeCobertura([delRadar('2026-12-01')], '2026-12-04')?.texto)
      .toContain('1 de diciembre')
  })

  it('habla SIEMPRE, tambien al dia: ver que avanza es el punto', () => {
    // Antes callaba cuando la cola estaba al dia. Lo cambio Giovanny el
    // 27-dic-2026: el dia que la fuente se queda quieta, lo que avisa es que
    // la fecha de ayer siga ahi manana.
    for (const hoy of ['2026-11-14', '2026-11-15']) {
      const a = avisoDeCobertura([delRadar('2026-11-14')], hoy)
      expect(a?.texto, hoy).toBe('Datos abiertos al 14 de noviembre')
      expect(a?.atraso, hoy).toBeNull()
    }
  })

  it('pasados 7 dias lo declara ATRASADO y dice que hacer', () => {
    expect(avisoDeCobertura([delRadar('2026-11-07')], '2026-11-14')?.atraso).toBeNull()
    const a = avisoDeCobertura([delRadar('2026-11-06')], '2026-11-14')
    expect(a?.dias).toBe(8)
    expect(a?.atraso).toBe('Los datos abiertos están atrasados: usa Buscar procesos nuevos')
    expect(a?.texto).toBe('Datos abiertos al 6 de noviembre')
  })

  it('calla cuando no hay con que medir', () => {
    expect(avisoDeCobertura([], '2026-11-14')).toBeNull()
    expect(avisoDeCobertura([delRadar(null)], '2026-11-14')).toBeNull()
  })

  it('IGNORA lo que no es del radar: no dice nada de la frescura de la fuente', () => {
    // Una historica cargada a mano con fecha de hoy no significa que el
    // dataset este al dia.
    const historica = {
      id: 'h1', migrado: true,
      cronograma: { publicacion: ts('2026-11-14') },
      radar: null,
    } as never
    const a = avisoDeCobertura([historica, delRadar('2026-11-12')], '2026-11-14')
    expect(a?.texto).toContain('12 de noviembre')
  })

  it('hastaDondeLlegaLaCola cuenta los dias', () => {
    const r = hastaDondeLlegaLaCola([delRadar('2026-11-12')], '2026-11-14')
    expect(r).toEqual({ fecha: '2026-11-12', dias: 2 })
  })

  it('una publicacion en el FUTURO no produce dias negativos', () => {
    const r = hastaDondeLlegaLaCola([delRadar('2026-11-20')], '2026-11-14')
    expect(r.dias).toBe(0)
  })

  it('fechaEnPalabras cubre los doce meses y no deja ceros a la izquierda', () => {
    expect(fechaEnPalabras('2026-01-01')).toBe('1 de enero')
    expect(fechaEnPalabras('2026-09-05')).toBe('5 de septiembre')
    expect(fechaEnPalabras('2026-12-31')).toBe('31 de diciembre')
    for (let m = 1; m <= 12; m++) {
      const iso = `2026-${String(m).padStart(2, '0')}-15`
      expect(fechaEnPalabras(iso), iso).toMatch(/^15 de [a-z]+$/)
    }
  })
})

// ───────────────────────────────────────────────────────────────────────────
// LA CITA DE FUENTE
//
// Esto NO es un test de redaccion: es un test de CUMPLIMIENTO. La directriz 2
// del concepto juridico sobre el acceso al SECOP exige citar la fuente
// «inmediatamente», y lo que se cita es el NOMBRE del portal que nos autoriza
// a existir — no una descripcion nuestra de el. Por eso va fijado al byte:
// un «mejoramos la redaccion» de paso nos devuelve al incumplimiento sin que
// nadie se entere, y era el unico incumplimiento VERIFICADO que teniamos.
// Si alguna vez hay que cambiarlo, que sea con el concepto a la vista y
// rompiendo este test a proposito.
// ───────────────────────────────────────────────────────────────────────────
describe('CITA_FUENTE_RADAR', () => {
  it('es el texto EXACTO del portal, sin parafrasear', () => {
    expect(CITA_FUENTE_RADAR).toBe('Fuente: PORTAL DE DATOS ABIERTOS - SECOPII')
  })

  it('no se adorna con cosas que la directriz no pide', () => {
    // Ni fecha inventada, ni «segun», ni condicionales: es una atribucion.
    expect(CITA_FUENTE_RADAR).not.toMatch(/\d{4}/)
    expect(CITA_FUENTE_RADAR).not.toMatch(/aproximad|posiblemente|seg[uú]n nuestra/i)
  })
})

// ── v1.2 · LA MANIFESTACIÓN DE INTERÉS ────────────────────────────────────

const HOY_M = '2026-12-05'

// `conCierreIso` fija `estado: 'detectada'` DESPUÉS de `...extra`, así que el
// estado no se puede pasar por el helper: se pisa sobre el documento ya hecho.
// Igual el cronograma. Es deliberado del helper (todo lo del radar nace
// detectado), y acá se respeta en vez de retocar el helper de 100 pruebas.
const con = <T extends LicitacionConId>(l: T, patch: Partial<Licitacion>) =>
  ({ ...l, ...patch }) as LicitacionConId

describe('clasificarManifestacion — las cuatro situaciones', () => {
  it('1 · SIN FASE de manifestación: no aplica (sale MENOR_CUANTIA y puede quedar verde)', () => {
    // Una mínima cuantía nunca tuvo puerta. Y una menor cuantía de la
    // modalidad «Sin Manifestacion Interes» tampoco.
    expect(clasificarManifestacion(
      conFase('2026-12-20', 'minima_cuantia', 'Presentación de oferta', []),
      HOY_M)).toBe('no_aplica')
    expect(clasificarManifestacion(
      conFase('2026-12-20', 'menor_cuantia', 'Presentación de oferta', []),
      HOY_M)).toBe('no_aplica')
  })

  it('2 · ABIERTA y SIN FECHA: sin_confirmar (amarillo + el panel la exige)', () => {
    const l = conFase('2026-12-20', 'menor_cuantia', FASE_MANIFESTACION, [])
    expect(manifestacionAbiertaAlDetectar(l)).toBe(true)
    expect(clasificarManifestacion(l, HOY_M)).toBe('sin_confirmar')
  })

  // 15 (8-dic-2026) · Era el paso 3 de la escalera y devolvía `llego_tarde`.
  // Ya no existe: el caso inferido baja por la escalera como cualquier otro.
  it('3 · INFERIDA como cerrada, sin fecha: `sin_confirmar`, no un grupo aparte', () => {
    const l = conFase('2026-12-20', 'menor_cuantia',
      FASE_PRESENTACION_OFERTA, [FASE_MANIFESTACION])
    expect(clasificarManifestacion(l, HOY_M)).toBe('sin_confirmar')
  })

  it('4 · ABIERTA, el plazo pasó y nadie registró ni descartó: revision_gerencia', () => {
    const l = conFase('2026-11-30', 'menor_cuantia', FASE_MANIFESTACION, [])
    expect(clasificarManifestacion(l, HOY_M)).toBe('revision_gerencia')
  })

  it('con la FECHA REGISTRADA vuelve a la bandeja normal: el punto 6 se encarga', () => {
    const base = conFase('2026-12-20', 'menor_cuantia', FASE_MANIFESTACION, [])
    const l = con(base, {
      cronograma: { ...base.cronograma, manifestacion: AHORA },
    })
    expect(clasificarManifestacion(l, HOY_M)).toBe('no_aplica')
  })

  it('NUNCA SOBRESCRIBE UNA DECISIÓN HUMANA: cualquier estado movido sale de la cola', () => {
    // `detectada` es el único estado que escribe el radar, así que cualquier
    // otro lo puso alguien. Ni se le exige la fecha ni se le reclama nada.
    for (const e of ESTADOS_LICITACION.filter(x => x !== 'detectada')) {
      const l = con(conFase('2026-11-30', 'menor_cuantia', FASE_MANIFESTACION, []), { estado: e })
      expect(clasificarManifestacion(l, HOY_M), e).toBe('no_aplica')
    }
  })
})

// 15 (8-dic-2026) · Este bloque probaba `llegoTarde`, que era un alias de
// `manifestacionCerrada` y desapareció con el grupo «llegaron tarde». La
// PROPIEDAD que probaba sigue importando —es un hecho sobre la detección, no
// sobre el estado— así que se conserva, apuntada a la función que queda.
describe('manifestacionCerrada — se deriva y SOBREVIVE al triage', () => {
  it('sigue siendo verdadero después de que alguien lo descarte', () => {
    // Mismo argumento que `vencioEsperando`: es un hecho sobre la DETECCIÓN,
    // y `radar` está protegido, así que no cambia nunca.
    for (const e of ['detectada', 'descartada', 'presentada'] as EstadoLicitacion[]) {
      const l = con(conFase('2026-11-20', 'menor_cuantia',
        FASE_PRESENTACION_OFERTA, [FASE_MANIFESTACION]), { estado: e })
      expect(manifestacionCerrada(l), e).toBe(true)
    }
  })

  it('sin `radar` es false: no vino del radar, no hay fase que inferir', () => {
    expect(manifestacionCerrada(lic({ radar: null }))).toBe(false)
  })

  it('pero ya NO decide el grupo: seguir siendo true no aparta la fila', () => {
    // La inferencia sobrevive como HECHO y pierde su CONSECUENCIA. Es
    // exactamente lo que pidió Giovanny: se marca, no se esconde.
    const l = conFase('2026-12-20', 'menor_cuantia',
      FASE_PRESENTACION_OFERTA, [FASE_MANIFESTACION], { id: 'x' })
    expect(manifestacionCerrada(l)).toBe(true)
    expect(repartirRadar([l], HOY_M, 4).vigentes.map(x => x.id)).toEqual(['x'])
  })
})

describe('repartirRadar — la cola de gerencia, y el inferido que ya no se aparta', () => {
  const tarde = (id: string, iso: string) => conFase(iso, 'menor_cuantia',
    FASE_PRESENTACION_OFERTA, [FASE_MANIFESTACION], { id })
  const gerencia = (id: string, iso: string) => conFase(iso, 'menor_cuantia',
    FASE_MANIFESTACION, [], { id })

  // 15 (8-dic-2026) · Esta prueba decía lo contrario: que el inferido salía en
  // su propio grupo «llegaron tarde» y NO en vigentes. La decisión de Giovanny
  // del 7-dic-2026 la invirtió. Se reescribe en vez de borrarse, porque lo que
  // hay que fijar es justamente que ya NO se aparta.
  it('el INFERIDO va a vigentes —trabajable— y no a un grupo aparte ni a noAlcanza', () => {
    const r = repartirRadar(
      [tarde('t1', '2026-12-20'), tarde('t2', '2026-12-18')], HOY_M, 4)
    // Ojo al orden: `vigentes` ordena por cierre ASCENDENTE (lo que cierra
    // antes, arriba). El grupo viejo ordenaba al revés —lo más reciente
    // primero— porque era un contador, no una cola de trabajo. Al volver a la
    // bandeja, el inferido se ordena como cualquier fila trabajable.
    expect(r.vigentes.map(l => l.id)).toEqual(['t2', 't1'])
    expect(r.noAlcanza).toEqual([])
    expect(r.revisionGerencia).toEqual([])
  })

  it('y queda MARCADO: su situación es `sin_confirmar`, el amarillo que se audita', () => {
    expect(clasificarManifestacion(tarde('t1', '2026-12-20'), HOY_M))
      .toBe('sin_confirmar')
  })

  it('el motivo `manifestacion_cerrada` ya no existe: la inferencia no saca de la cola', () => {
    // Lo que puede sacar una fila sigue siendo el TIEMPO, no la conjetura.
    expect(porQueNoAlcanza(tarde('t1', '2026-12-20'), HOY_M, 4)).toBeNull()
  })

  it('REVISIÓN DE GERENCIA sale en su cola y NO se esconde en los vencidos', () => {
    const r = repartirRadar([gerencia('g1', '2026-11-30')], HOY_M, 4)
    expect(r.revisionGerencia.map(l => l.id)).toEqual(['g1'])
    expect(r.noAlcanza).toEqual([])
  })

  it('un vencido CUALQUIERA sigue yendo a noAlcanza, no a la cola de gerencia', () => {
    // La cola es para una omisión nuestra, no para todo lo que venció.
    const r = repartirRadar([conCierreIso('2026-11-30')], HOY_M, 4)
    expect(r.revisionGerencia).toEqual([])
    expect(r.noAlcanza.map(x => x.porque.motivo)).toEqual(['plazo_vencido'])
  })

  it('cuando gerencia la marca revisada, SALE de la cola', () => {
    const l = gerencia('g2', '2026-11-30')
    expect(enRevisionDeGerencia(l, HOY_M)).toBe(true)
    const revisada = con(l, {
      revision_gerencia: {
        justificacion: 'Se detectó el mismo día del cierre.',
        por: 'uid-karen', en: AHORA,
        revisada_por: 'uid-gerencia', revisada_en: AHORA,
      },
    })
    expect(enRevisionDeGerencia(revisada, HOY_M)).toBe(false)
    expect(repartirRadar([revisada], HOY_M, 4).revisionGerencia).toEqual([])
  })

  it('justificada pero SIN marcar: sigue en la cola', () => {
    // El valor de la cola es lo que queda escrito, y justificar no es cerrar.
    const l = con(gerencia('g3', '2026-11-30'), {
      revision_gerencia: {
        justificacion: 'Llegó el viernes a las 6 p.m.',
        por: 'uid-karen', en: AHORA, revisada_por: null, revisada_en: null,
      },
    })
    expect(enRevisionDeGerencia(l, HOY_M)).toBe(true)
  })
})

describe('compuertaManifestacion — exige el dato para COMPROMETERSE, no para mirar', () => {
  const sinFecha = conFase('2026-12-20', 'menor_cuantia', FASE_MANIFESTACION, [])

  it('bloquea los tres estados de compromiso', () => {
    for (const d of ['en_preparacion', 'manifestada', 'presentada'] as EstadoLicitacion[]) {
      const c = compuertaManifestacion(sinFecha, d)
      expect(c.permite, d).toBe(false)
      expect(c.razon).toBe(TEXTO_MANIFESTACION.compuerta_titulo)
    }
  })

  it('NO bloquea evaluar ni descartar: mirar no cuesta y descartar es una salida', () => {
    // Bloquear el descarte dejaría al proceso sin ninguna salida, que es la
    // definición de una trampa.
    for (const d of ['en_evaluacion', 'descartada'] as EstadoLicitacion[]) {
      expect(compuertaManifestacion(sinFecha, d).permite, d).toBe(true)
    }
  })

  it('admitirlo no abre la compuerta: sin la fecha no pasa a preparación', () => {
    const admitido = con(sinFecha, { estado: 'en_evaluacion' })
    expect(compuertaManifestacion(admitido, 'en_preparacion').permite).toBe(false)
    const preparando = con(sinFecha, { estado: 'en_preparacion' })
    expect(compuertaManifestacion(preparando, 'presentada').permite).toBe(false)
  })

  it('una menor cuantía sin fase del radar (a mano o del buscador) también la pide', () => {
    const aMano = con(sinFecha, { estado: 'en_evaluacion', radar: null })
    expect(compuertaManifestacion(aMano, 'en_preparacion').permite).toBe(false)
  })

  it('sin manifestación de por medio no estorba, y a quien ya manifestó tampoco', () => {
    const otra = con(sinFecha, { estado: 'en_evaluacion', radar: null, modalidad: 'licitacion_publica' })
    expect(compuertaManifestacion(otra, 'en_preparacion').permite).toBe(true)
    const manifestado = con(sinFecha, { estado: 'manifestada' })
    expect(compuertaManifestacion(manifestado, 'presentada').permite).toBe(true)
  })

  it('con la fecha registrada no bloquea nada', () => {
    const conFecha = con(sinFecha, {
      cronograma: { ...sinFecha.cronograma, manifestacion: AHORA },
    })
    for (const d of ESTADOS_LICITACION) {
      expect(compuertaManifestacion(conFecha, d).permite, d).toBe(true)
    }
  })
})

describe('TEXTO_MANIFESTACION — ningún texto de pantalla señala a nadie', () => {
  const textos = Object.entries(TEXTO_MANIFESTACION)

  it('ninguno dice «incumplimiento» ni palabras de reproche', () => {
    // No es cosmética: el módulo no está en servicio, los avisos del punto 6
    // acaban de construirse y la fecha que falta no está en datos abiertos.
    // Escribir «incumplimiento» sería una afirmación falsa.
    const prohibidas = [
      'incumplimiento', 'incumpli', 'omisión', 'omision', 'negligen', 'culpa',
      'responsable', 'error', 'falla', 'nadie lo', 'no lo hizo', 'descuido',
      'sanción', 'sancion', 'reproche',
    ]
    for (const [clave, texto] of textos) {
      const t = texto.toLowerCase()
      for (const mala of prohibidas) {
        expect(t.includes(mala), `${clave} contiene «${mala}»: ${texto}`).toBe(false)
      }
    }
  })

  it('ninguno nombra a una persona ni a un rol como sujeto de la falta', () => {
    // `gerencia` SÍ aparece —es quien revisa, no quien falló— y por eso la
    // prueba mira la construcción: nada de «X no …» ni «X dejó …».
    for (const [clave, texto] of textos) {
      expect(/\b(Karen|Giovanny)\b/i.test(texto), clave).toBe(false)
      expect(/\b(nadie|alguien)\s+\w*(ó|o)\b/i.test(texto), `${clave}: ${texto}`).toBe(false)
    }
  })

  // 15 (8-dic-2026) · Esta prueba EXIGÍA la frase «No había nada que hacer».
  // Giovanny la declaró falsa para el caso inferido, así que ahora exige lo
  // contrario: que la frase no esté en ningún texto de pantalla.
  it('ningún texto afirma ya «no había nada que hacer»', () => {
    for (const [clave, texto] of textos) {
      expect(/nada que hacer/i.test(texto), `${clave}: ${texto}`).toBe(false)
    }
  })

  it('el contador que queda se apoya en el dato duro, y lo dice', () => {
    expect(TEXTO_MANIFESTACION.subtitulo_no_creadas).toContain('cierre de ofertas')
    expect(TEXTO_MANIFESTACION.subtitulo_no_creadas).toContain('no una')
  })

  it('la cola habla del PROCESO, no de la persona', () => {
    expect(TEXTO_MANIFESTACION.subtitulo_revision).toContain('venció sin registro')
    expect(TEXTO_MANIFESTACION.seccion_revision).toBe('Revisión de gerencia')
    // 15 (8-dic-2026, decisión de Giovanny): el POSIBLEMENTE va adelante,
    // porque acá cae también el caso inferido y «se pudo» afirmaría más de lo
    // que el dato sostiene. La prueba fija el hedge, no solo la frase.
    expect(TEXTO_MANIFESTACION.subtitulo_revision)
      .toContain('Posiblemente se podía y no se hizo')
    expect(TEXTO_MANIFESTACION.subtitulo_revision).not.toMatch(/se pudo/)
  })
})

// ── LA REGLA DE NEGOCIO DE GIOVANNY (7-dic-2026) ──────────────
//
// «La creación del proceso nunca se suprime por inferencia de manifestación;
// solo el cierre de ofertas vencido al nacer suprime el T0. Ante duda, se
// crea, se marca MANIFESTACION_SIN_CONFIRMAR y se audita.»
//
// Lo que este bloque fija es la mitad VISIBLE de la regla: que ninguna
// inferencia de fase saca un proceso de la pantalla. La mitad del nacimiento
// se cumple por construcción —ni `clasificarProceso` ni `planearEscritura`
// reciben fase ni cronograma de manifestación— y está escrita en
// `docs/recall-radar.md`, sección 1-bis.
describe('la inferencia de manifestación NUNCA saca un proceso de la vista', () => {
  const HORAS = 4

  // Los cuatro estados en que puede estar la manifestación de un documento
  // del radar, incluido el que motivo todo esto: un documento SIN fase,
  // como CATAM, escrito por una corrida anterior a la captura de fase.
  const sinFase = conFase('2026-12-20', 'menor_cuantia', null, [])
  const abierta = conFase('2026-12-20', 'menor_cuantia', FASE_MANIFESTACION, [])
  const inferida = conFase('2026-12-20', 'menor_cuantia',
    FASE_PRESENTACION_OFERTA, [FASE_MANIFESTACION])
  const vencidaEsperando = conFase('2026-11-30', 'menor_cuantia', FASE_MANIFESTACION, [])
  const casos: [string, LicitacionConId][] = [
    ['sin fase (documento viejo, como CATAM)', sinFase],
    ['manifestación ABIERTA y sin fecha', abierta],
    ['la INFERENCIA dice que cerró', inferida],
    ['abierta y el plazo pasó', vencidaEsperando],
  ]

  /** En qué grupo de la cola cae. `DESAPARECIÓ` si en ninguno. */
  const grupoDe = (l: LicitacionConId) => {
    const r = repartirRadar([l], HOY_M, HORAS)
    if (r.sinFecha.length) return 'sinFecha'
    if (r.vigentes.length) return 'vigentes'
    if (r.noAlcanza.length) return 'noAlcanza'
    if (r.revisionGerencia.length) return 'revisionGerencia'
    return 'DESAPARECIÓ'
  }

  it('cada situación tiene su grupo, y ninguna cae en «ninguno»', () => {
    // El que importa es el tercero: la inferencia lo manda a su propia
    // sección, NO lo borra. Y el primero —sin fase, el caso de CATAM— se
    // queda en la bandeja normal, trabajable: no hay dato con que marcarlo,
    // y la ausencia de dato no se convierte en un descarte.
    expect(grupoDe(sinFase)).toBe('vigentes')
    expect(grupoDe(abierta)).toBe('vigentes')
    // 15 (8-dic-2026) · Antes era 'llegaronTarde'. Ahora la regla de #320 —la
    // inferencia NUNCA lo saca de la vista— se cumple más fuerte: ya no lo
    // aparta ni siquiera a un rincón propio.
    expect(grupoDe(inferida)).toBe('vigentes')
    expect(grupoDe(vencidaEsperando)).toBe('revisionGerencia')
  })

  it('la partición es exhaustiva: la cola no pierde ni duplica filas', () => {
    const todas = casos.map(([, l]) => l)
    const r = repartirRadar(todas, HOY_M, HORAS)
    const vistas = [
      ...r.sinFecha, ...r.vigentes, ...r.noAlcanza.map(x => x.l),
      ...r.revisionGerencia,
    ].map(x => x.id).sort()
    expect(vistas).toEqual(todas.map(x => x.id).sort())
  })

  it('las DOS SALIDAS siguen abiertas en los cuatro casos: evaluar y descartar', () => {
    // Sin esto la regla sería papel: un proceso visible al que no se le puede
    // hacer nada es un descarte silencioso con más pasos.
    for (const [nombre, l] of casos) {
      expect(compuertaManifestacion(l, 'en_evaluacion').permite, nombre).toBe(true)
      expect(compuertaManifestacion(l, 'descartada').permite, nombre).toBe(true)
    }
  })

  it('y la inferencia tampoco apaga el reloj: el cierre futuro sigue contando', () => {
    // La inferencia describe la PUERTA, no el plazo. El cierre del proceso
    // inferido sigue en el futuro y el documento lo conserva — lo que se
    // suprime por dato duro es otra cosa (cierre vencido AL NACER).
    expect(nacioVencida(inferida)).toBe(false)
    expect(manifestacionCerrada(inferida)).toBe(true)
    // 15 (8-dic-2026): antes acá decía 'llego_tarde'. La regla de #320 se
    // cumple ahora más fuerte: el inferido no se aparta a ningún rincón.
    expect(clasificarManifestacion(inferida, HOY_M)).toBe('sin_confirmar')
  })
})

// ── INSTRUCCIÓN 15 · LA DECISIÓN DE GIOVANNY DEL 7-dic-2026 ───────────────
//
// «Solo llegan al panel los vigentes y los de fecha no confirmada; el muerto
// confirmado por cierre vencido no llega. El inferido no es muerto: se marca y
// se audita.»
//
// Esto REVISA la asimetría del #312. Las tres pruebas de abajo son las tres
// mitades de la regla, y la tercera es la que protege al #316 de esta misma
// instrucción: mover el inferido NO devolvió al panel al muerto confirmado.
describe('instrucción 15 — el inferido se marca, el muerto confirmado no entra', () => {
  const HORAS = 4

  /**
   * `nacioVencida` compara el cierre contra `creado_en`, NO contra hoy — es un
   * hecho sobre el nacimiento. Así que el caso duro hay que fabricarlo con su
   * fecha de nacimiento, o la prueba pasaría por el motivo equivocado.
   */
  const nacidaEn = (l: LicitacionConId, nacio: string): LicitacionConId => {
    const d = new Date(`${nacio}T12:00:00`)
    return {
      ...l,
      creado_en: { toMillis: () => d.getTime(), toDate: () => d } as unknown as Timestamp,
    }
  }

  it('(a) INFERIDO → `sin_confirmar`, y en la bandeja trabajable', () => {
    const l = conFase('2026-12-20', 'menor_cuantia',
      FASE_PRESENTACION_OFERTA, [FASE_MANIFESTACION], { id: 'inf' })
    // marcado…
    expect(clasificarManifestacion(l, HOY_M)).toBe('sin_confirmar')
    // …y trabajable: en `vigentes`, no apartado ni atenuado por la inferencia
    expect(repartirRadar([l], HOY_M, HORAS).vigentes.map(x => x.id)).toEqual(['inf'])
    expect(porQueNoAlcanza(l, HOY_M, HORAS)).toBeNull()
    // …y las dos salidas siguen abiertas
    expect(compuertaManifestacion(l, 'en_evaluacion').permite).toBe(true)
    expect(compuertaManifestacion(l, 'descartada').permite).toBe(true)
  })

  it('(b) VIGENTE normal sigue normal: la 15 no lo tocó', () => {
    const abierta = conFase('2026-12-20', 'menor_cuantia',
      FASE_MANIFESTACION, [], { id: 'ab' })
    expect(clasificarManifestacion(abierta, HOY_M)).toBe('sin_confirmar')
    expect(repartirRadar([abierta], HOY_M, HORAS).vigentes.map(x => x.id)).toEqual(['ab'])

    // Y una mínima cuantía, que nunca tuvo puerta, sigue en `no_aplica`.
    const minima = conFase('2026-12-20', 'minima_cuantia', null, [], { id: 'mc' })
    expect(clasificarManifestacion(minima, HOY_M)).toBe('no_aplica')
  })

  it('(c) NACIÓ VENCIDA por cierre duro: el #316 sigue en pie, NO regresó al panel', () => {
    // La exclusión del #316 es sobre el dato duro —cierre de ofertas vencido al
    // nacer— y vive en la creación, no acá. Esta prueba fija que la 15 no la
    // tocó: la condición sigue siendo verdadera para el caso duro y falsa para
    // el inferido, que es justo la asimetría que Giovanny mandó conservar.
    const nacioMuerta = nacidaEn(conFase('2026-11-30', 'menor_cuantia',
      FASE_PRESENTACION_OFERTA, [FASE_MANIFESTACION], { id: 'dura' }), '2026-12-02')
    expect(nacioVencida(nacioMuerta)).toBe(true)

    const inferido = nacidaEn(conFase('2026-12-20', 'menor_cuantia',
      FASE_PRESENTACION_OFERTA, [FASE_MANIFESTACION], { id: 'inf' }), '2026-12-02')
    expect(nacioVencida(inferido)).toBe(false)
  })

  it('la asimetría, dicha en una sola línea: dato duro suprime, inferencia marca', () => {
    const duro = nacidaEn(conFase('2026-11-30', 'menor_cuantia',
      FASE_PRESENTACION_OFERTA, [FASE_MANIFESTACION]), '2026-12-02')
    const inferido = nacidaEn(conFase('2026-12-20', 'menor_cuantia',
      FASE_PRESENTACION_OFERTA, [FASE_MANIFESTACION]), '2026-12-02')
    // los dos comparten la MISMA inferencia…
    expect(manifestacionCerrada(duro)).toBe(true)
    expect(manifestacionCerrada(inferido)).toBe(true)
    // …y se separan solo por el dato duro
    expect(nacioVencida(duro)).toBe(true)
    expect(nacioVencida(inferido)).toBe(false)
    // el que no tiene dato duro queda marcado, no suprimido
    expect(clasificarManifestacion(inferido, HOY_M)).toBe('sin_confirmar')
  })
})

// ── Radar solo con lo alcanzable ───────────────────────────────────────────

describe('lo vencido sale del Radar', () => {
  const HOY_V = '2026-12-27'
  const ENTREGA = '2026-12-20'
  const fecha = (iso: string) => {
    const d = new Date(`${iso}T12:00:00`)
    return { toMillis: () => d.getTime(), toDate: () => d } as unknown as Timestamp
  }
  const radarDoc = (
    o: { cierre?: string | null; manif?: string; creado?: string }
      & Partial<Licitacion> & { id?: string },
  ) => {
    const { cierre = null, manif, creado = '2026-12-01', ...extra } = o
    return lic({
      estado: 'detectada',
      modalidad: 'menor_cuantia',
      radar: {
        senal: 'texto_coincide', terminos: ['redes'], vocabulario_version: 'v1.0',
        corrida: 'c1', fase: null, fases_previas: [], portafolio: null,
        origen_fecha: 'publicacion',
      },
      creado_en: fecha(creado),
      cronograma: {
        publicacion: null, sorteo: null, adjudicacion: null,
        manifestacion: manif ? fecha(manif) : null,
        cierre: cierre ? fecha(cierre) : null,
      },
      ...extra,
    })
  }

  it('el día del cierre todavía está en el Radar; al siguiente sale', () => {
    const l = radarDoc({ cierre: HOY_V })
    expect(seccionDe(l, HOY_V)).toBe('radar')
    expect(seccionDe(l, '2026-12-28')).toBe('vencidas')
  })

  it('sin fecha de cierre se queda en el Radar', () => {
    expect(seccionDe(radarDoc({ cierre: null }), HOY_V)).toBe('radar')
  })

  it('con la manifestación escrita ya pasada sale, aunque el cierre siga vivo', () => {
    const l = radarDoc({ cierre: '2027-01-15', manif: '2026-12-22' })
    expect(seccionDe(l, HOY_V)).toBe('vencidas')
    expect(fechaDeVencimiento(l, HOY_V)).toEqual({ fecha: '2026-12-22', por: 'manifestacion' })
  })

  it('si NEG ya lo tomó, la manifestación pasada no lo mueve', () => {
    const l = radarDoc({ cierre: '2026-12-01', manif: '2026-11-25', estado: 'manifestada' })
    expect(seccionDe(l, HOY_V)).toBe('activas')
  })

  it('Radar + Se vencieron suman lo de antes: ninguno se pierde', () => {
    const ls = [
      radarDoc({ cierre: '2027-01-10' }),
      radarDoc({ cierre: null }),
      radarDoc({ cierre: '2026-12-01' }),
      radarDoc({ cierre: '2026-12-22', creado: '2026-12-24' }),
      radarDoc({ cierre: '2027-01-15', manif: '2026-12-22' }),
    ]
    const c = contarSecciones(ls, HOY_V)
    expect(c.radar).toBe(2)
    expect(c.vencidas).toBe(3)
    expect(c.radar + c.vencidas).toBe(ls.length)
  })

  it('separa lo que llegó vencido, lo que esperó y lo anterior a la entrega', () => {
    const v = repartirVencidas([
      radarDoc({ id: 'viejo', cierre: '2026-12-01' }),
      radarDoc({ id: 'espero', cierre: '2026-12-22' }),
      radarDoc({ id: 'tarde', cierre: '2026-12-22', creado: '2026-12-24' }),
      radarDoc({ id: 'vivo', cierre: '2027-01-10' }),
    ], HOY_V, ENTREGA)
    expect(v.esperando.map(f => f.l.id)).toEqual(['espero'])
    expect(v.llegaron.map(f => f.l.id)).toEqual(['tarde'])
    expect(v.anteriores.map(f => f.l.id)).toEqual(['viejo'])
  })

  it('el vencido el mismo día de la entrega ya cuenta', () => {
    const v = repartirVencidas([radarDoc({ cierre: ENTREGA })], HOY_V, ENTREGA)
    expect(v.esperando).toHaveLength(1)
    expect(v.anteriores).toHaveLength(0)
  })

  it('los registros de prueba no salen en ninguna parte', () => {
    const l = radarDoc({ cierre: '2026-12-22', de_prueba: true })
    expect(seccionDe(l, HOY_V)).toBe('fuera_de_bandeja')
    expect(seccionDe({ estado: 'en_evaluacion', de_prueba: true })).toBe('fuera_de_bandeja')
    expect(repartirVencidas([l], HOY_V, ENTREGA).esperando).toHaveLength(0)
    expect(capacidadSemanal([l], HOY_V)).toMatchObject({
      vencidas_esperando: 0, nacieron_vencidas: 0,
    })
  })

  it('toda menor cuantía sin fecha de manifestación pide verificarla', () => {
    expect(pideVerificarManifestacion(radarDoc({}))).toBe(true)
    expect(pideVerificarManifestacion(radarDoc({ manif: '2027-01-05' }))).toBe(false)
    expect(pideVerificarManifestacion(radarDoc({ modalidad: 'minima_cuantia' }))).toBe(false)
    expect(pideVerificarManifestacion(radarDoc({ estado: 'en_evaluacion' }))).toBe(false)
  })

  it('la fecha de entrega mal escrita cae al valor por defecto', () => {
    expect(fechaEntregaValida('2027-01-12')).toBe('2027-01-12')
    for (const malo of [undefined, null, 20270104, '4-ene', '2027-13-40']) {
      expect(fechaEntregaValida(malo)).toBe(FECHA_ENTREGA_DEFAULT)
    }
  })
})

describe('lo que todavía no recibe ofertas', () => {
  const OBS = 'Presentación de observaciones'
  const HOY_P = '2026-12-27'
  const enPliego = (
    cierre: string, extra?: Partial<Licitacion> & { id?: string },
  ) => conCierreIso(cierre, {
    radar: {
      senal: 'texto_coincide', terminos: ['redes'], vocabulario_version: 'v1.0',
      corrida: 'c1', fase: OBS, fases_previas: [], portafolio: null, origen_fecha: 'publicacion',
    },
    ...extra,
  })

  it('un pliego con la fecha provisional pasada sigue en el Radar, sin rojo', () => {
    const l = enPliego('2026-11-30', { fase_actual: OBS })
    expect(seccionDe(l, HOY_P)).toBe('radar')
    expect(porQueNoAlcanza(l, HOY_P, HU)).toBeNull()
    const r = repartirRadar([l], HOY_P, HU)
    expect(r.vigentes).toHaveLength(1)
    expect(r.noAlcanza).toHaveLength(0)
    expect(vencioEsperando(l, HOY_P)).toBe(false)
  })

  it('a tres días de la fecha provisional no hay aviso de plazo ni de filo', () => {
    const l = enPliego('2026-12-30')
    expect(porQueNoAlcanza(l, '2026-12-28', HU)).toBeNull()
    expect(avisoAlFilo(l, '2026-12-28', HU)).toBeNull()
  })

  it('al publicarse la fase siguiente toma la fecha real', () => {
    const l = enPliego('2026-11-30', { fase_actual: 'Presentación de oferta' })
    expect(seccionDe(l, HOY_P)).toBe('vencidas')
    expect(porQueNoAlcanza(l, HOY_P, HU)?.motivo).toBe('plazo_vencido')
  })

  it('con la publicación en duda no sale del Radar; confirmada, vence', () => {
    const l = conCierreIso('2026-12-01', { estado_fuente: 'borrador' })
    expect(seccionDe(l, HOY_P)).toBe('radar')
    expect(seccionDe({
      ...l, confirmacion_secop: { respuesta: 'publicado' },
    } as typeof l, HOY_P)).toBe('vencidas')
  })

  it('sin fase actual y con la fecha pasada se comporta como siempre', () => {
    expect(seccionDe(enPliego('2026-11-30'), HOY_P)).toBe('vencidas')
  })
})

/**
 * En menor cuantía manda la manifestación mientras no se haya manifestado.
 * El caso que lo motivó: San Mateo, con manifestación vencida el 23 de
 * diciembre y cierre el 30 — por el cierre parecía una semana de trabajo por
 * delante y no quedaba nada.
 */
describe('fechaQueGobierna', () => {
  // `ts` de arriba solo trae `toMillis`; acá hace falta también `toDate`.
  const tsp = (ms: number) => ({
    toMillis: () => ms, toDate: () => new Date(ms),
  } as unknown as Timestamp)
  const dia = (iso: string, hora = '17:00') => tsp(new Date(`${iso}T${hora}:00Z`).getTime())
  const mc = (extra: Partial<Licitacion> & { id?: string }) => lic({
    modalidad: 'menor_cuantia', estado: 'detectada', ...extra,
  })
  const cron = (manifestacion: Timestamp | null, cierre: Timestamp | null) =>
    ({ publicacion: null, manifestacion, sorteo: null, cierre, adjudicacion: null })

  it('menor cuantía sin manifestar: manda la manifestación, no el cierre', () => {
    const l = mc({ cronograma: cron(dia('2026-12-23'), dia('2026-12-30')) })
    const g = fechaQueGobierna(l)
    expect(g.por).toBe('manifestacion')
    expect(g.fecha).toBe('2026-12-23')
  })

  it('vencida manda igual: es lo que explica que la fila no sea trabajable', () => {
    // Caer al cierre cuando la manifestación ya pasó es justo el error viejo.
    const l = mc({ cronograma: cron(dia('2026-12-23'), dia('2027-01-30')) })
    expect(fechaQueGobierna(l).por).toBe('manifestacion')
  })

  it('ya manifestada: manda el cierre', () => {
    const l = mc({ estado: 'manifestada', cronograma: cron(dia('2026-12-23'), dia('2026-12-30')) })
    expect(fechaQueGobierna(l)).toMatchObject({ por: 'cierre', fecha: '2026-12-30' })
  })

  it('otra modalidad: manda el cierre aunque haya fecha de manifestación', () => {
    const l = lic({
      modalidad: 'minima_cuantia', estado: 'detectada',
      cronograma: cron(dia('2026-12-23'), dia('2026-12-30')),
    })
    expect(fechaQueGobierna(l).por).toBe('cierre')
  })

  it('menor cuantía sin fecha de manifestación: manda el cierre', () => {
    const l = mc({ cronograma: cron(null, dia('2026-12-30')) })
    expect(fechaQueGobierna(l)).toMatchObject({ por: 'cierre', fecha: '2026-12-30' })
  })

  it('ordena por el instante, no por el día — no pierde precisión', () => {
    // `ordenarPorCierre` ordenaba por milisegundos; bajar a día dejaría dos
    // procesos del mismo día en orden arbitrario.
    const manana = mc({ id: 'a', cronograma: cron(dia('2026-12-30', '09:00'), null) })
    const tarde = mc({ id: 'b', cronograma: cron(dia('2026-12-30', '18:00'), null) })
    expect([tarde, manana].sort(ordenarPorFechaQueGobierna).map(x => x.id)).toEqual(['a', 'b'])
  })

  it('la manifestación cercana gana el puesto a un cierre lejano', () => {
    // Es el cambio de comportamiento del bloque: esta fila sube.
    const urgente = mc({ id: 'manif', cronograma: cron(dia('2026-12-28'), dia('2027-02-01')) })
    const otra = lic({ id: 'cierre', cronograma: cron(null, dia('2027-01-05')) })
    expect([otra, urgente].sort(ordenarPorFechaQueGobierna).map(x => x.id))
      .toEqual(['manif', 'cierre'])
  })

  it('sin reloj va al final, y el desempate es estable', () => {
    const sin = mc({ id: 'sin', cronograma: cron(null, null) })
    const con = mc({ id: 'con', cronograma: cron(dia('2027-01-05'), null) })
    expect([sin, con].sort(ordenarPorFechaQueGobierna)[0].id).toBe('con')
    expect([con, sin].sort(ordenarPorFechaQueGobierna)[0].id).toBe('con')
  })
})
