/**
 * La corrida del radar (B.2, capa pura) — guarda de volumen, re-escritura
 * idempotente y registro. Sin red: el `fetch` global queda roto a propósito.
 *
 * Estas tres son las decisiones que pueden hacer daño —volcar el histórico
 * sobre la bandeja, pisar el trabajo de Karen, o dejar una corrida sin
 * rastro— así que se prueban acá y no con un deploy.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createHash } from 'node:crypto'
import FIXTURES from './fixtures/secop.p6dx-8zbt.json'
import {
  GUARDA_VOLUMEN, evaluarVolumen, evaluarVentana, diasDeVentana,
  CAMPOS_REFRESCABLES, CAMPOS_PROTEGIDOS, CAMPOS_DEL_PANEL, avisosDeLaFuente,
  MAX_AVISOS_FUENTE,
  patchRadarSobreExistente, hayQueEscribir, planearEscritura, completarSiFalta,
  indiceAdopcion,
  preservandoLoDePersona,
  construirRegistroCorrida, marcaSiguiente, resumenLegible, cuantosCrearia,
  sellarParaEscritura, fechasATimestamp, ACTOR_RADAR,
  avanzarEstadoRadar, MAX_CORRIDAS_EN_HISTORIAL, ESTADO_RADAR_INICIAL,
  resolverPorPortafolio, lotesDePortafolios, TOPE_IN_FIRESTORE,
  naceVencido, enMilisegundos, portafoliosParaRefrescar,
} from '../radarCorrida'
import {
  ingerirSecop, construirResumenCorrida, colapsarPorProceso, mapearProceso,
  type FilaSecop, type LicitacionDetectada,
} from '../secopMapeo'
import { PISO_POR_ZONA_COP, bajoElPisoDeZona } from '../semaforo'

import {
  ventanaIngesta, urlPorPortafolios, lotesDeRelectura, LIMITE_RELECTURA,
} from '../secopConsulta'

const hash = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8)
type Caso = { consulta: string; filas: FilaSecop[] }
const casos = FIXTURES.casos as unknown as Record<string, Caso>
const caso = (k: string): FilaSecop[] => casos[k].filas

/**
 * Las filas de `caso(...)` son de **Distrito Capital de Bogotá** (verificado
 * contra el fixture), o sea zona principal: piso de $20.000.000. Desde A0 el
 * piso depende del departamento, así que estos tests fijan el suyo acá y
 * siguen diciendo exactamente lo que decían.
 *
 * El piso de la zona con viaje ($80M) se prueba donde vive la decisión, en
 * `zonasRadar.test.ts` — duplicarlo acá sería tener dos fuentes del mismo
 * número y que una envejezca.
 */
const DEPTO_FIXTURE = 'Distrito Capital de Bogotá'
const PISO_PRESUPUESTO_COP = PISO_POR_ZONA_COP.principal
const bajoElPiso = (v: number | null | undefined) => bajoElPisoDeZona(DEPTO_FIXTURE, v)

/**
 * EL DÍA DE LA CORRIDA para las pruebas que NO miden la cuarta exclusión.
 *
 * Anterior al cierre más antiguo de las fixtures (2016-10-31), así que
 * `naceVencido` es falso para todas y estas pruebas siguen midiendo lo que
 * medían antes del 7-dic-2026. Las de la exclusión fijan su propio día.
 *
 * El parámetro es OBLIGATORIO en `planearEscritura` a propósito: un default
 * habría dejado la exclusión apagada en silencio en cualquier llamador nuevo.
 */
const ANTES_DE_TODO_CIERRE = '2016-01-01'

let fetchOriginal: typeof globalThis.fetch
beforeAll(() => {
  fetchOriginal = globalThis.fetch
  globalThis.fetch = (() => { throw new Error('sin red') }) as unknown as typeof globalThis.fetch
})
afterAll(() => { globalThis.fetch = fetchOriginal })

/** Un documento del radar, tomado de una fila real. */
function docDe(k: string): LicitacionDetectada {
  const { procesos } = colapsarPorProceso(caso(k))
  const r = mapearProceso(procesos[0], hash)
  if (!r) throw new Error('mapeo null')
  return r.doc
}

const AHORA = new Date('2026-11-09T12:00:00.000Z')

// ── 1. Guarda de volumen ─────────────────────────────────────────────────────

describe('guarda de VENTANA — antes de la primera petición', () => {
  // Esto vivía aguas abajo de la cosecha, y con `desde: null` la corrida moría
  // por memoria trayendo 319.531 filas antes de poder decir su propia razón.
  const sinInicio = { desde: null, hasta: '2026-11-11' }

  it('sin inicio NO procede, y lo dice sin haber consultado nada', () => {
    const r = evaluarVentana(sinInicio)
    expect(r.procede).toBe(false)
    expect(r.motivo).toContain('VENTANA SIN INICIO')
    expect(r.consultada).toBe(false)
    // LA FORMA ES PARTE DE LA HONESTIDAD: sin `crearia`, el registro no puede
    // leerse como "la API no trajo nada".
    expect(r).not.toHaveProperty('crearia')
    expect(r).not.toHaveProperty('tope')
  })

  it('una ventana de 45 días procede', () => {
    expect(evaluarVentana({ desde: '2026-09-27', hasta: '2026-11-11' }).procede).toBe(true)
  })

  it('más de 120 días no procede', () => {
    const r = evaluarVentana({ desde: '2026-01-01', hasta: '2026-11-11' })
    expect(r.procede).toBe(false)
    expect(r.motivo).toContain('VENTANA DEMASIADO ANCHA')
  })

  it('la escotilla autorizada pasa igual, pero tiene que decirlo', () => {
    expect(evaluarVentana(sinInicio, { autorizado_manual: true }).procede).toBe(true)
  })

  it('`evaluarVolumen` DELEGA las reglas de ventana: un solo nacimiento', () => {
    // Si alguien vuelve a copiar las reglas en el evaluador de abajo, este test
    // lo atrapa en cuanto los dos textos dejen de coincidir.
    const v = { ...sinInicio, primera_corrida: true }
    const arriba = evaluarVentana(v)
    const abajo = evaluarVolumen(999, v)
    expect(abajo.procede).toBe(false)
    expect(abajo.motivo).toBe(arriba.motivo)
    expect(abajo.sugerencia).toBe(arriba.sugerencia)
    // Y el de abajo SÍ trae lo contado, porque ahí ya se consultó.
    expect(abajo.consultada).toBe(true)
    expect(abajo.crearia).toBe(999)
  })
})

describe('guarda de volumen — que la primera corrida no vuelque el histórico', () => {
  it('una corrida diaria normal pasa', () => {
    const v = ventanaIngesta('2026-11-08', AHORA)
    const r = evaluarVolumen(18, v)
    expect(r.procede).toBe(true)
    expect(r.tope).toBe(GUARDA_VOLUMEN.MAX_CREADOS_POR_CORRIDA)
    expect(r.motivo).toBeNull()
  })

  it('CLAVE: la primera corrida (sin marca) NO procede sola', () => {
    // Su ventana es todo el histórico: 27.214 procesos solo del territorio.
    const v = ventanaIngesta(null, AHORA)
    expect(v.primera_corrida).toBe(true)
    expect(v.desde).toBeNull()
    const r = evaluarVolumen(27_214, v)
    expect(r.procede).toBe(false)
    expect(r.dias_ventana).toBeNull()
    expect(r.motivo).toMatch(/VENTANA SIN INICIO/)
    expect(r.sugerencia).toMatch(/barrido manual/)
  })

  it('la primera corrida CON ventana explícita tiene un tope más bajo', () => {
    const v = { desde: '2026-09-25', hasta: '2026-11-09', primera_corrida: true }
    expect(evaluarVolumen(40, v).procede).toBe(true)
    const r = evaluarVolumen(51, v)
    expect(r.procede).toBe(false)
    expect(r.tope).toBe(GUARDA_VOLUMEN.MAX_CREADOS_PRIMERA_CORRIDA)
    expect(r.motivo).toMatch(/primera corrida/)
  })

  it('una ventana demasiado ancha es un barrido, no una corrida', () => {
    const v = { desde: '2026-01-01', hasta: '2026-11-09', primera_corrida: false }
    expect(diasDeVentana(v)).toBe(312)
    const r = evaluarVolumen(10, v)
    expect(r.procede).toBe(false)
    expect(r.motivo).toMatch(/VENTANA DEMASIADO ANCHA: 312 días/)
  })

  it('demasiados documentos nuevos detienen la corrida', () => {
    const v = ventanaIngesta('2026-11-01', AHORA)
    const r = evaluarVolumen(201, v)
    expect(r.procede).toBe(false)
    expect(r.motivo).toMatch(/DEMASIADOS DOCUMENTOS NUEVOS: 201/)
    expect(evaluarVolumen(200, v).procede).toBe(true)
  })

  it('la escotilla existe pero hay que declararla', () => {
    const v = ventanaIngesta(null, AHORA)
    const r = evaluarVolumen(27_214, v, { autorizado_manual: true })
    expect(r.procede).toBe(true)
    expect(r.crearia).toBe(27_214)      // queda escrito cuánto se autorizó
  })

  it('el solape por defecto cabe en la ventana permitida', () => {
    const v = ventanaIngesta('2026-11-09', AHORA)
    // 14 y se queda en 14 (27-dic-2026): ver `DIAS_SOLAPE_DEFECTO`.
    expect(v.solape_dias).toBe(14)
    expect(diasDeVentana(v)!).toBeLessThanOrEqual(GUARDA_VOLUMEN.MAX_DIAS_VENTANA)
    expect(evaluarVolumen(5, v).procede).toBe(true)
  })
})

// ── 2. Re-escritura idempotente ──────────────────────────────────────────────

describe('re-escritura: el radar no pisa el trabajo humano', () => {
  it('la partición de campos es completa y disjunta', () => {
    const r = new Set<string>(CAMPOS_REFRESCABLES)
    const p = new Set<string>(CAMPOS_PROTEGIDOS)
    const ambos = [...r].filter(c => p.has(c))
    expect(ambos, 'un campo no puede ser refrescable y protegido').toEqual([])
    // La exhaustividad la verifica el compilador (`_TODOS_LOS_CAMPOS`); acá se
    // comprueba contra un documento real, que es la otra mitad del contrato.
    const doc = docDe('minima_limpia')
    const sinClasificar = Object.keys(doc).filter(c => !r.has(c) && !p.has(c))
    expect(sinClasificar).toEqual([])
  })

  it('CLAVE: leer dos veces el MISMO proceso no escribe nada', () => {
    const doc = docDe('minima_limpia')
    const p = patchRadarSobreExistente(doc, doc)
    expect(p.cambios).toEqual([])
    expect(p.patch).toEqual({})
    expect(hayQueEscribir(p)).toBe(false)
  })

  it('CLAVE: el SELLO de la corrida no es un cambio material', () => {
    // El mapeo produce siempre `corrida: null` y el escritor le pone el id al
    // crear. Comparar el guardado (con sello) contra el mapeado (sin sello)
    // hacía que `radar` saliera como cambio material en TODOS los documentos
    // y en TODAS las corridas. Medido en producción el 12-nov-2026: la corrida
    // de las 19:00 reportó 24 cambios materiales, los 24 en `radar`, ninguno
    // real. Un campo que grita siempre es la forma de que nadie mire la lista.
    const guardado = docDe('minima_limpia')
    const sellado = { ...guardado, radar: { ...guardado.radar, corrida: 'corr-2026-11-12' } }
    const mapeado = { ...guardado, radar: { ...guardado.radar, corrida: null } }
    const p = patchRadarSobreExistente(sellado, mapeado)
    expect(p.cambios_materiales).toEqual([])
    expect(p.patch).toEqual({})
  })

  it('un cambio REAL dentro de `radar` sí se cuenta', () => {
    // La otra mitad: ignorar el sello no puede volver ciega la comparación.
    const guardado = docDe('minima_limpia')
    const sellado = { ...guardado, radar: { ...guardado.radar, corrida: 'corr-1' } }
    const otro = {
      ...guardado,
      radar: { ...guardado.radar, corrida: null, vocabulario_version: 'v2.0' },
    }
    expect(patchRadarSobreExistente(sellado, otro).cambios_materiales).toEqual(['radar'])
  })

  it('COMPLETA-SI-FALTA: el documento viejo gana `fase` y `portafolio`', () => {
    // Los que el radar escribió antes de capturarlas no las tienen, y `radar`
    // es protegido. Sin esto nunca las tendrían.
    const guardado = docDe('minima_limpia')
    const viejo = { ...guardado, radar: { ...guardado.radar, corrida: 'corr-1' } }
    delete (viejo.radar as Record<string, unknown>).fase
    delete (viejo.radar as Record<string, unknown>).portafolio
    const nuevo = {
      ...guardado,
      radar: {
        ...guardado.radar, corrida: null,
        fase: 'Presentación de oferta', portafolio: 'CO1.BDOS.123',
      },
    }
    const p = patchRadarSobreExistente(viejo, nuevo)
    expect(p.patch.radar?.fase).toBe('Presentación de oferta')
    expect(p.patch.radar?.portafolio).toBe('CO1.BDOS.123')
    // Rellenar un hueco no es un cambio material.
    expect(p.cambios_materiales).toEqual([])
    // Y el sello que ya tenía NO se pierde al completar.
    expect(p.patch.radar?.corrida).toBe('corr-1')
  })

  it('COMPLETAR NO ES SOBRESCRIBIR: un sub-campo con valor se queda', () => {
    const guardado = docDe('minima_limpia')
    const viejo = {
      ...guardado,
      radar: { ...guardado.radar, corrida: 'corr-1', fase: 'Presentación de oferta' },
    }
    const nuevo = {
      ...guardado,
      radar: { ...guardado.radar, corrida: null, fase: 'OTRA COSA' },
    }
    const p = patchRadarSobreExistente(viejo, nuevo)
    expect(p.patch.radar).toBeUndefined()
    // Eso sí: la discrepancia se CUENTA. Para eso está cambios_materiales.
    expect(p.cambios_materiales).toEqual(['radar'])
  })

  it('CLAVE: el refresco NO BORRA las fechas que escribió una persona', () => {
    // El límite de manifestación no existe en datos abiertos: si alguien lo
    // escribe, el documento es el único lugar del mundo donde está. El mapeo
    // lo trae siempre en `null`, así que sin la guarda la primera corrida
    // posterior se lo llevaba — en silencio.
    const base = docDe('minima_limpia')
    const conFechas = {
      ...base,
      cronograma: {
        ...base.cronograma,
        manifestacion: '2026-11-15T05:00:00.000Z',
        sorteo: '2026-11-17T05:00:00.000Z',
      },
    }
    // El cast es el TIPO diciendo la verdad: `LicitacionDetectada` declara
    // `manifestacion: null` porque el radar nunca la produce. El documento
    // GUARDADO sí puede tenerla — la escribió una persona.
    const p = patchRadarSobreExistente(conFechas as unknown as LicitacionDetectada, base)
    expect(p.cambios).toEqual([])
    expect(p.patch).toEqual({})
  })

  it('y el cierre SÍ se sigue refrescando: la guarda no congela el cronograma', () => {
    const base = docDe('minima_limpia')
    const conFechas = { ...base, cronograma: { ...base.cronograma, manifestacion: '2026-11-15T05:00:00.000Z' } }
    const corregido = { ...base, cronograma: { ...base.cronograma, cierre: '2026-12-01T05:00:00.000Z' } }
    const p = patchRadarSobreExistente(conFechas as unknown as LicitacionDetectada, corregido)
    expect(p.cambios).toEqual(['cronograma'])
    expect(p.patch.cronograma?.cierre).toBe('2026-12-01T05:00:00.000Z')
    // La fecha de la persona viaja intacta dentro del patch.
    expect(p.patch.cronograma?.manifestacion).toBe('2026-11-15T05:00:00.000Z')
  })

  it('la categoría que llega TARDE sí se refresca — para eso es el solape', () => {
    const viejo = { ...docDe('categoria_unspecified'), categoria_unspsc: null }
    const nuevo = { ...viejo, categoria_unspsc: 'V1.72101500' }
    const p = patchRadarSobreExistente(viejo, nuevo)
    expect(p.cambios).toEqual(['categoria_unspsc'])
    expect(p.patch.categoria_unspsc).toBe('V1.72101500')
  })

  it('el presupuesto corregido y el cierre nuevo se refrescan', () => {
    const viejo = docDe('minima_limpia')
    const nuevo: LicitacionDetectada = {
      ...viejo,
      presupuesto_oficial: 9_000_000,
      cronograma: { ...viejo.cronograma, cierre: '2025-02-01T05:00:00.000Z' },
    }
    const p = patchRadarSobreExistente(viejo, nuevo)
    expect(p.cambios.sort()).toEqual(['cronograma', 'presupuesto_oficial'])
  })

  it('CLAVE: NO toca el estado, el consecutivo, el semáforo ni el override', () => {
    const base = docDe('minima_limpia')
    // Como quedaría tras el trabajo de una persona.
    const trabajado = {
      ...base,
      estado: 'en_preparacion',
      consecutivo: 'LIC-2026-0007',
      semaforo: 'rojo',
      semaforo_version: 'v1.0',
      override_manual: { por: 'uid-karen', motivo: 'vale la pena' },
      oferta_neg: 5_500_000,
      manifestaciones: 12,
      responsable_uid: 'uid-karen',
      activa: true,
    } as unknown as LicitacionDetectada
    // Y el origen vuelve a traer el documento recién nacido.
    const p = patchRadarSobreExistente(trabajado, base)
    for (const campo of CAMPOS_PROTEGIDOS) {
      expect(Object.keys(p.patch), campo).not.toContain(campo)
    }
    expect(p.patch).toEqual({})     // nada descriptivo cambió
    expect(hayQueEscribir(p)).toBe(false)
  })

  it('un cambio de MODALIDAD se cuenta, no se escribe', () => {
    // Cambiarla sin recalcular el semáforo dejaría un verde con modalidad roja,
    // y recalcular es un acto explícito (invariante 5).
    const viejo = docDe('minima_limpia')
    const nuevo = { ...viejo, modalidad: 'menor_cuantia' as const }
    const p = patchRadarSobreExistente(viejo, nuevo)
    expect(p.cambios).toEqual([])
    expect(p.cambios_materiales).toEqual(['modalidad'])
  })

  it('un documento viejo sin el campo no cuenta como cambio material', () => {
    const nuevo = docDe('minima_limpia')
    const viejoSinModalidad: Partial<LicitacionDetectada> = { ...nuevo }
    delete viejoSinModalidad.modalidad
    const p = patchRadarSobreExistente(viejoSinModalidad, nuevo)
    expect(p.cambios_materiales).toEqual([])
  })
})

describe('el sello del escritor', () => {
  it('agrega lo que el mapeo no puede saber, y nada más', () => {
    const doc = docDe('minima_limpia')
    const sellado = sellarParaEscritura(doc, { corrida: 'corr-1', ahora: 'T', actor: ACTOR_RADAR })
    expect(sellado.creado_por).toBe('radar_secop')
    expect(sellado.actualizado_por).toBe('radar_secop')
    expect(sellado.creado_en).toBe('T')
    expect(sellado.actualizado_en).toBe('T')
    // El CUARTO campo del grupo del semaforo. El mapeo escribe valor, motivos y
    // version; la FECHA es del escritor, porque el mapeo es puro y no tiene
    // reloj. Faltaba, y `Licitacion` la declara obligatoria.
    expect(sellado.semaforo_calculado_en).toBe('T')
    expect(sellado.semaforo).toBe(doc.semaforo)
    expect(sellado.semaforo_version).toBe(doc.semaforo_version)
    expect((sellado.radar as { corrida: string }).corrida).toBe('corr-1')
    // Lo demás queda intacto.
    expect(sellado.id_secop).toBe(doc.id_secop)
    expect(sellado.estado).toBe('detectada')
  })

  it('`responsable_uid` nace VACÍO: nadie es dueño de lo que nadie miró', () => {
    const sellado = sellarParaEscritura(docDe('minima_limpia'),
      { corrida: 'c', ahora: 'T0', actor: ACTOR_RADAR })
    expect(sellado.responsable_uid).toBe('')
  })

  it('las fechas ISO se convierten con la fábrica que inyecte el escritor', () => {
    const doc = docDe('minima_limpia')
    expect(typeof doc.cronograma.publicacion).toBe('string')
    const conv = fechasATimestamp(doc, iso => ({ ts: iso }))
    expect(conv.cronograma.publicacion).toEqual({ ts: '2025-01-20T05:00:00.000Z' })
    expect(conv.cronograma.manifestacion).toBeNull()
    expect(conv.cronograma.sorteo).toBeNull()
    expect(conv.cronograma.adjudicacion).toBeNull()
  })

  it('un cronograma sin fechas no inventa Timestamps', () => {
    const doc = docDe('sin_fecha_publicacion')
    const conv = fechasATimestamp(doc, iso => ({ ts: iso }))
    expect(conv.cronograma.publicacion).toBeNull()
    expect(conv.cronograma.cierre).toBeNull()
  })
})

// ── 3. Plan de escritura ─────────────────────────────────────────────────────

describe('plan de escritura', () => {
  const reporte = () => ingerirSecop(Object.values(casos).flatMap(c => c.filas), hash)

  it('sin nada en la colección, se crea todo lo que no está bajo el piso', () => {
    const rep = reporte()
    const bajo = rep.registros.filter(r => bajoElPiso(r.doc.presupuesto_oficial))
    expect(bajo.length, 'las fixtures traen casos bajo el piso').toBeGreaterThan(0)
    const plan = planearEscritura(rep.registros, new Map(), ANTES_DE_TODO_CIERRE)
    expect(plan.crear).toHaveLength(rep.registros.length - bajo.length)
    expect(plan.excluidos_por_piso.procesos).toBe(bajo.length)
    expect(plan.refrescar).toEqual([])
    expect(plan.sin_cambio).toBe(0)
    expect(cuantosCrearia(rep, new Set(), ANTES_DE_TODO_CIERRE)).toBe(plan.crear.length)
  })

  // ── ADOPCIÓN INVERSA: el documento que creó el botón (27-dic-2026) ────
  //
  // Es la prueba del requisito de Giovanny: no puede haber duplicados. El
  // botón crea con `puerta_CO1_NTC_…` y sin `id_secop`; el radar identifica
  // por `CO1.REQ`. Sin adopción, el mismo proceso queda dos veces.
  describe('adopción inversa de lo que nació por el botón', () => {
    const NTC = 'CO1.NTC.11408169'
    const URL = 'https://community.secop.gov.co/Public/Tendering/'
      + `OpportunityDetail/Index?noticeUID=${NTC}&isFromPublicArea=True`

    /** Un documento como el que escribe la puerta, con lo de la persona ya puesto. */
    const docDePuerta = (doc: LicitacionDetectada) => ({
      id_secop: null,
      url_proceso: URL,
      numero_proceso: doc.numero_proceso,
      entidad: { ...doc.entidad, departamento: '', ciudad: '', nit: '' },
      objeto: doc.objeto,
      presupuesto_oficial: doc.presupuesto_oficial,
      estado: 'admitida',
      revisado_por: 'una-persona',
    } as unknown as Partial<LicitacionDetectada>)

    /** La misma fila, pero con el `url_proceso` del dato abierto apuntando al NTC. */
    const conUrl = (r: { doc: LicitacionDetectada; meta: { doc_id: string } }) => ({
      ...r, doc: { ...r.doc, url_proceso: URL },
    })

    const unaFila = () => {
      const rep = reporte()
      const r = rep.registros.find(x => !bajoElPiso(x.doc.presupuesto_oficial))
      expect(r, 'la fixture trae al menos uno sobre el piso').toBeDefined()
      return conUrl(r!)
    }

    it('lo reconoce por el NTC y lo REFRESCA en vez de crearlo', () => {
      const r = unaFila()
      const existentes = new Map([['puerta_CO1_NTC_11408169', docDePuerta(r.doc)]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE, [],
        indiceAdopcion(existentes))
      expect(plan.crear, 'no crea el gemelo').toEqual([])
      expect(plan.adopciones.adoptados).toEqual([
        { doc_id: 'puerta_CO1_NTC_11408169', por: 'notice_uid' },
      ])
      // Refresca el documento DEL BOTÓN, por su propio id.
      expect(plan.refrescar.map(x => x.doc_id)).toEqual(['puerta_CO1_NTC_11408169'])
    })

    it('adoptar COMPLETA el documento y no pisa lo que escribió una persona', () => {
      // El botón no ve el departamento; el dato abierto sí. Adoptar es
      // completar. Lo que la persona decidió —el estado, quién revisó— no
      // está entre los campos refrescables y por eso no aparece en el patch.
      const r = unaFila()
      const existentes = new Map([['puerta_CO1_NTC_11408169', docDePuerta(r.doc)]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE, [],
        indiceAdopcion(existentes))
      const patch = plan.refrescar[0].patch as Record<string, unknown>
      expect(Object.keys(patch)).not.toContain('estado')
      expect(Object.keys(patch)).not.toContain('revisado_por')
      expect(Object.keys(patch)).not.toContain('puerta')
    })

    it('el piso NO lo descarta: un documento que ya existe no se vuelve a juzgar', () => {
      // El caso que más importa: la persona admitió un proceso de $6M por el
      // botón. Si el piso se preguntara antes de adoptar, ese documento se
      // quedaría sin refrescar para siempre, y encima en silencio.
      const rep = reporte()
      const r = conUrl(rep.registros.find(x => bajoElPiso(x.doc.presupuesto_oficial))!)
      const existentes = new Map([['puerta_CO1_NTC_11408169', docDePuerta(r.doc)]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE, [],
        indiceAdopcion(existentes))
      expect(plan.adopciones.adoptados).toHaveLength(1)
      expect(plan.excluidos_por_piso.procesos).toBe(0)
      expect(plan.crear).toEqual([])
    })

    it('si cambió la FASE, lo reconoce por entidad + número sin sufijo', () => {
      // Sin NTC en el documento guardado (url vacía), queda el emparejamiento
      // por texto. Es el respaldo, no la vía principal.
      const r = unaFila()
      const sinUrl = { ...docDePuerta(r.doc), url_proceso: '' }
      const existentes = new Map([['puerta_X', sinUrl]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE, [],
        indiceAdopcion(existentes))
      expect(plan.adopciones.adoptados).toEqual([
        { doc_id: 'puerta_X', por: 'entidad_referencia' },
      ])
      expect(plan.crear).toEqual([])
    })

    it('ANTE LA DUDA no fusiona Y TAMPOCO crea', () => {
      // Dos documentos con la misma clave: fusionar mezclaría dos procesos y
      // es irreversible; crear dejaría el duplicado. Se cuenta y lo mira una
      // persona.
      const r = unaFila()
      const a = { ...docDePuerta(r.doc), url_proceso: '' }
      const existentes = new Map([['puerta_A', a], ['puerta_B', { ...a }]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE, [],
        indiceAdopcion(existentes))
      expect(plan.crear).toEqual([])
      expect(plan.refrescar).toEqual([])
      expect(plan.adopciones.adoptados).toEqual([])
      expect(plan.adopciones.dudosas).toHaveLength(1)
      expect(plan.adopciones.dudosas[0].doc_ids).toEqual(['puerta_A', 'puerta_B'])
    })

    it('un documento nacido del RADAR no entra al índice de adopción', () => {
      // Tiene `id_secop`: ya se encuentra por su doc id. Indexarlo acá sería
      // una segunda forma de emparejarlo, con la posibilidad de que las dos
      // no coincidan.
      const rep = reporte()
      const existentes = new Map(rep.registros.map(r => [r.meta.doc_id, r.doc]))
      const ix = indiceAdopcion(existentes)
      expect(ix.por_notice_uid.size).toBe(0)
      expect(ix.por_entidad_referencia.size).toBe(0)
    })

    it('sin índice de adopción el comportamiento es el de siempre', () => {
      // La adopción es opt-in: el parámetro por defecto no cambia nada, y eso
      // es lo que permitió meterla sin tocar a los callers que no adoptan.
      const r = unaFila()
      const existentes = new Map([['puerta_CO1_NTC_11408169', docDePuerta(r.doc)]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE)
      expect(plan.crear).toHaveLength(1)
      expect(plan.adopciones.adoptados).toEqual([])
    })
  })

  /**
   * RE-PUBLICACIONES. Medido el 27-dic-2026: 8 pares de documentos nacidos del
   * radar comparten entidad y número, y 7 de ellos tienen el número idéntico —
   * el radar no se cruzaba consigo mismo. Ver `republicados.ts`.
   */
  describe('la entidad vuelve a publicar el mismo proceso', () => {
    /** El documento viejo: el MISMO proceso, con otro `id_secop`. */
    const elViejo = (doc: LicitacionDetectada, extra: Record<string, unknown> = {}) => ({
      id_secop: 'CO1.REQ.00000000',
      numero_proceso: doc.numero_proceso,
      entidad: { ...doc.entidad },
      objeto: doc.objeto,
      estado: 'detectada',
      ...extra,
    } as unknown as Partial<LicitacionDetectada>)

    const unaFila = () => {
      const rep = reporte()
      const r = rep.registros.find(x => !bajoElPiso(x.doc.presupuesto_oficial))
      expect(r, 'la fixture trae al menos uno sobre el piso').toBeDefined()
      return r!
    }

    it('CLAVE: si el anterior sigue VIVO, no nace otro', () => {
      const r = unaFila()
      const existentes = new Map([['viejo', elViejo(r.doc)]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE)
      expect(plan.crear).toEqual([])
      expect(plan.republicados.actualizados.map(x => x.doc_id)).toEqual(['viejo'])
      expect(plan.refrescar.map(x => x.doc_id)).toEqual(['viejo'])
    })

    it('y al viejo se le pone el identificador del aviso NUEVO', () => {
      // Si se quedara con el viejo, la corrida de mañana volvería a no
      // encontrarlo: es el bucle que creó los pares duplicados.
      const r = unaFila()
      const existentes = new Map([['viejo', elViejo(r.doc)]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE)
      const { patch, cambios } = plan.refrescar[0]
      expect((patch as Record<string, unknown>).id_secop).toBe(r.doc.id_secop)
      expect(cambios).toContain('id_secop (republicado)')
    })

    it('lo que escribió una persona en el viejo NO se pisa', () => {
      const r = unaFila()
      const existentes = new Map([['viejo', elViejo(r.doc, {
        estado: 'en_evaluacion', responsable_uid: 'karen', revisado_por: 'karen',
      })]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE)
      const patch = plan.refrescar[0].patch as Record<string, unknown>
      expect(Object.keys(patch)).not.toContain('estado')
      expect(Object.keys(patch)).not.toContain('responsable_uid')
      expect(Object.keys(patch)).not.toContain('revisado_por')
    })

    it('si el anterior está DESCARTADO, el nuevo NACE con el cartel enlazado', () => {
      const r = unaFila()
      const existentes = new Map([['viejo', elViejo(r.doc, {
        estado: 'descartada', motivo_descarte: 'SORTEO',
      })]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE)
      expect(plan.crear).toHaveLength(1)
      expect(plan.refrescar).toEqual([])
      const aviso = plan.crear[0].doc.republicacion
      expect(aviso?.clase).toBe('republicado')
      expect(aviso?.de).toBe('viejo')
      expect(aviso?.texto).toContain('El anterior se descartó')
      expect(plan.republicados.nacidos).toHaveLength(1)
    })

    it('mismo número y otro OBJETO: nace marcado, nunca fusionado', () => {
      const r = unaFila()
      const existentes = new Map([['viejo', elViejo(r.doc, {
        objeto: 'SUMINISTRO DE PAPELERIA PARA LA VIGENCIA',
      })]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE)
      expect(plan.crear).toHaveLength(1)
      expect(plan.crear[0].doc.republicacion?.clase).toBe('posible_duplicado')
      expect(plan.republicados.marcados).toHaveLength(1)
    })

    it('CLAVE: dos VIVOS iguales → refresca uno y SEÑALA el otro', () => {
      const r = unaFila()
      const existentes = new Map([
        ['viejo_a', elViejo(r.doc)],
        ['viejo_b', elViejo(r.doc, { estado: 'en_preparacion' })],
      ])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE)
      expect(plan.crear).toEqual([])
      expect(plan.republicados.actualizados.map(x => x.doc_id)).toEqual(['viejo_a'])
      expect(plan.republicados.marcados.map(x => x.doc_id)).toEqual(['viejo_b'])
      // El señalado recibe SOLO el cartel: nada más de ese documento se toca.
      const señalado = plan.refrescar.find(x => x.doc_id === 'viejo_b')
      expect(Object.keys(señalado!.patch as Record<string, unknown>)).toEqual(['republicacion'])
      expect((señalado!.patch as Record<string, any>).republicacion.clase)
        .toBe('posible_duplicado')
    })

    it('y no se le pisa el cartel a quien ya tenía uno', () => {
      const r = unaFila()
      const existentes = new Map([
        ['viejo_a', elViejo(r.doc)],
        ['viejo_b', elViejo(r.doc, {
          estado: 'en_preparacion',
          republicacion: { de: 'otro', clase: 'posible_duplicado', texto: 'ya estaba dicho' },
        })],
      ])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE)
      expect(plan.republicados.marcados).toEqual([])
      expect(plan.refrescar.some(x => x.doc_id === 'viejo_b')).toBe(false)
    })

    it('CLAVE: dos candidatos que no dicen lo mismo NO crean y NO tocan nada', () => {
      const r = unaFila()
      const existentes = new Map([
        ['viejo_a', elViejo(r.doc)],
        ['viejo_b', elViejo(r.doc, { objeto: 'SUMINISTRO DE PAPELERIA PARA LA VIGENCIA' })],
      ])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE)
      expect(plan.crear).toEqual([])
      expect(plan.refrescar).toEqual([])
      expect(plan.republicados.actualizados).toEqual([])
      expect(plan.republicados.por_verificar).toHaveLength(1)
      expect(plan.republicados.por_verificar[0].doc_ids).toEqual(['viejo_a', 'viejo_b'])
    })

    it('el cartel es historia: el refresco no lo toca', () => {
      // Ni refrescable ni protegido: el origen no lo produce, así que tampoco
      // se COMPARA contra él (ver `CAMPOS_DEL_PANEL`).
      expect(CAMPOS_DEL_PANEL).toContain('republicacion')
      expect(CAMPOS_REFRESCABLES).not.toContain('republicacion')
      expect(CAMPOS_PROTEGIDOS).not.toContain('republicacion')
    })

    it('sin nada parecido, nace limpio y sin cartel', () => {
      const r = unaFila()
      const plan = planearEscritura([r], new Map(), ANTES_DE_TODO_CIERRE)
      expect(plan.crear).toHaveLength(1)
      expect(plan.crear[0].doc.republicacion).toBeUndefined()
      expect(plan.republicados).toEqual(
        { actualizados: [], nacidos: [], marcados: [], por_verificar: [] })
    })

    it('un documento del BOTÓN no entra por acá: lo cubre la adopción', () => {
      // Sin `id_secop` queda fuera del cruce de republicados a propósito: la
      // adopción lo empareja por NTC, que es identidad de verdad.
      const r = unaFila()
      const delBoton = {
        ...elViejo(r.doc), id_secop: null,
      } as unknown as Partial<LicitacionDetectada>
      const existentes = new Map([['del_boton', delBoton]])
      const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE)
      expect(plan.republicados.actualizados).toEqual([])
      expect(plan.crear).toHaveLength(1)
    })
  })

  it('con todo ya escrito e idéntico, NO se escribe nada', () => {
    const rep = reporte()
    const existentes = new Map(rep.registros.map(r => [r.meta.doc_id, r.doc]))
    const plan = planearEscritura(rep.registros, existentes, ANTES_DE_TODO_CIERRE)
    expect(plan.crear).toEqual([])
    expect(plan.refrescar).toEqual([])
    expect(plan.sin_cambio).toBe(rep.registros.length)
    expect(cuantosCrearia(rep, new Set(existentes.keys()), ANTES_DE_TODO_CIERRE)).toBe(0)
  })

  // ── El estado de la FUENTE sí se refresca (4-dic-2026) ────────────────

  it('una CANCELACIÓN de la fuente refresca el documento existente', () => {
    const rep = reporte()
    const [r] = rep.registros.filter(x => !bajoElPiso(x.doc.presupuesto_oficial))
    // El documento está vivo en la colección; la fuente ya dice cancelado.
    const existentes = new Map<string, Partial<LicitacionDetectada>>([
      [r.meta.doc_id, { ...r.doc, estado_fuente: 'seleccionado' }],
    ])
    const cancelado = { ...r, doc: { ...r.doc, estado_fuente: 'cancelado' as const } }
    const plan = planearEscritura([cancelado], existentes, ANTES_DE_TODO_CIERRE)
    expect(plan.refrescar).toHaveLength(1)
    // El día en que se vio el estado nuevo viaja junto: es lo que le da fecha
    // a la frase «Cancelado en SECOP · visto el …».
    expect(plan.refrescar[0].cambios).toEqual(['estado_fuente', 'estado_fuente_visto_en'])
    expect(plan.refrescar[0].patch.estado_fuente).toBe('cancelado')
    expect(plan.refrescar[0].patch.estado_fuente_visto_en).toBe(ANTES_DE_TODO_CIERRE)
    // Este está en `detectada`: no es de nadie, así que NO se le avisa a nadie.
    expect(plan.refrescar[0].patch).not.toHaveProperty('avisos_fuente')
    // Y NO se cuenta como cambio material: no se está pisando nada protegido.
    expect(plan.cambios_materiales).toEqual([])
  })

  it('EL ESTADO DE NEG NO SE TOCA, aunque la fuente diga cancelado', () => {
    // La regla que no se negocia. `estado` está en CAMPOS_PROTEGIDOS, así que
    // ni aparece en el patch; si alguien lo moviera a refrescables, el radar
    // podría borrar un «presentada» y este test cae.
    expect(CAMPOS_PROTEGIDOS).toContain('estado')
    expect(CAMPOS_REFRESCABLES).not.toContain('estado')
    expect(CAMPOS_REFRESCABLES).toContain('estado_fuente')

    const rep = reporte()
    const [r] = rep.registros.filter(x => !bajoElPiso(x.doc.presupuesto_oficial))
    // El cast es deliberado y vale explicarlo: `LicitacionDetectada['estado']`
    // es el literal `'detectada'`, así que el tipo del radar NO PUEDE expresar
    // otro estado. La protección es doble —el tipo y `CAMPOS_PROTEGIDOS`— y
    // para simular un documento que una persona ya movió hay que salirse del
    // tipo del radar, que es justamente la señal de que el radar no lo escribe.
    const yaPresentada = {
      ...r.doc, estado: 'presentada', estado_fuente: 'publicado',
    } as unknown as Partial<LicitacionDetectada>
    const existentes = new Map([[r.meta.doc_id, yaPresentada]])
    const cancelado = { ...r, doc: { ...r.doc, estado_fuente: 'cancelado' as const } }
    const plan = planearEscritura([cancelado], existentes, ANTES_DE_TODO_CIERRE)
    expect(plan.refrescar[0].patch).not.toHaveProperty('estado')
    // PERO SÍ SE AVISA: el proceso ya es de alguien —NEG presentó la oferta—,
    // así que el hecho de la fuente queda escrito al lado de la decisión.
    expect(plan.refrescar[0].cambios).toEqual([
      'estado_fuente', 'estado_fuente_visto_en', 'avisos_fuente (cancelado_en_secop)',
    ])
    const avisos = plan.refrescar[0].patch.avisos_fuente!
    expect(avisos).toHaveLength(1)
    expect(avisos[0].texto).toContain('Cancelado en SECOP')
    expect(avisos[0].texto).toContain('tu decisión sigue en pie')
    expect(avisos[0].atendido_por).toBeNull()
  })

  /**
   * LO QUE LA FUENTE CAMBIÓ Y ALGUIEN TIENE QUE VER (27-dic-2026). Medido
   * contra producción: 16 cancelados que el Radar mostraba vivos y 11 con el
   * cierre en otro día. Ver `avisosDeLaFuente`.
   */
  describe('avisos de la fuente', () => {
    const HOY = '2026-12-28'
    const base = (extra: Record<string, unknown>) =>
      ({ estado: 'en_preparacion', ...extra }) as unknown as Partial<LicitacionDetectada>
    const conCierre = (iso: string | null): Record<string, unknown> => ({
      cronograma: {
        publicacion: null, manifestacion: null, sorteo: null, adjudicacion: null,
        cierre: iso,
      },
    })
    const comoFila = (v: Record<string, unknown>) => v as unknown as LicitacionDetectada

    it('CLAVE: a quien NO es de nadie no se le avisa', () => {
      // Un `detectada` cancelado sale de los trabajables y queda consultable:
      // eso se ve sin avisar. El aviso es para lo que ya es de alguien.
      const avisos = avisosDeLaFuente(
        base({ estado: 'detectada', estado_fuente: 'abierto' }),
        { estado_fuente: 'cancelado' } as unknown as LicitacionDetectada, HOY)
      expect(avisos).toEqual([])
    })

    it('a un descartado tampoco: ya salió de juego', () => {
      const avisos = avisosDeLaFuente(
        base({ estado: 'descartada', estado_fuente: 'abierto' }),
        { estado_fuente: 'cancelado' } as unknown as LicitacionDetectada, HOY)
      expect(avisos).toEqual([])
    })

    it('cancelado en SECOP: avisa, con el día en que se VIO', () => {
      const avisos = avisosDeLaFuente(
        base({ estado_fuente: 'abierto' }),
        { estado_fuente: 'cancelado' } as unknown as LicitacionDetectada, HOY)
      expect(avisos).toHaveLength(1)
      expect(avisos[0].clase).toBe('cancelado_en_secop')
      expect(avisos[0].texto).toBe(
        'Cancelado en SECOP · visto el 28 de diciembre de 2026. '
        + 'No se cierra solo: tu decisión sigue en pie')
      expect(avisos[0].visto_el).toBe(HOY)
    })

    it('y no lo repite en cada corrida: avisa cuando CAMBIA', () => {
      const avisos = avisosDeLaFuente(
        base({ estado_fuente: 'cancelado' }),
        { estado_fuente: 'cancelado' } as unknown as LicitacionDetectada, HOY)
      expect(avisos).toEqual([])
    })

    it('suspendido también cuenta: la fuente lo detuvo igual', () => {
      const avisos = avisosDeLaFuente(
        base({ estado_fuente: 'abierto' }),
        { estado_fuente: 'suspendido' } as unknown as LicitacionDetectada, HOY)
      expect(avisos[0].texto).toContain('Suspendido en SECOP')
    })

    it('CLAVE: el cierre que se movió lo dice con las dos fechas', () => {
      const avisos = avisosDeLaFuente(
        base(conCierre('2027-01-20')), comoFila(conCierre('2027-01-27')), HOY)
      expect(avisos).toHaveLength(1)
      expect(avisos[0].clase).toBe('cierre_movido')
      expect(avisos[0].texto).toBe('El cierre cambió: del 20 de enero de 2027 al 27 de enero de 2027')
    })

    it('la misma fecha con otra HORA no es un cierre movido', () => {
      const avisos = avisosDeLaFuente(
        base(conCierre('2027-01-20T09:00:00.000Z')),
        comoFila(conCierre('2027-01-20T16:30:00.000Z')), HOY)
      expect(avisos).toEqual([])
    })

    it('un cierre que antes no existía no es un cambio: es un hueco que se llena', () => {
      const avisos = avisosDeLaFuente(
        base(conCierre(null)), comoFila(conCierre('2027-01-20')), HOY)
      expect(avisos).toEqual([])
    })

    it('y si la fuente deja de traer el cierre, tampoco se inventa un aviso', () => {
      const avisos = avisosDeLaFuente(
        base(conCierre('2027-01-20')), comoFila(conCierre(null)), HOY)
      expect(avisos).toEqual([])
    })

    it('los dos hechos a la vez salen como dos avisos', () => {
      const avisos = avisosDeLaFuente(
        base({ estado_fuente: 'abierto', ...conCierre('2027-01-20') }),
        { ...conCierre('2027-01-27'), estado_fuente: 'cancelado' } as unknown as LicitacionDetectada,
        HOY)
      expect(avisos.map(a => a.clase)).toEqual(['cancelado_en_secop', 'cierre_movido'])
    })

    it('los avisos se APILAN y los viejos no se pisan', () => {
      const rep = reporte()
      const [r] = rep.registros.filter(x => !bajoElPiso(x.doc.presupuesto_oficial))
      const viejo = {
        clase: 'cierre_movido' as const, texto: 'algo de noviembre',
        visto_el: '2026-11-10', atendido_por: 'karen', atendido_en: null,
      }
      const existentes = new Map([[r.meta.doc_id, {
        ...r.doc, estado: 'manifestada', estado_fuente: 'abierto', avisos_fuente: [viejo],
      } as unknown as Partial<LicitacionDetectada>]])
      const cancelado = { ...r, doc: { ...r.doc, estado_fuente: 'cancelado' as const } }
      const plan = planearEscritura([cancelado], existentes, ANTES_DE_TODO_CIERRE)
      const avisos = plan.refrescar[0].patch.avisos_fuente!
      expect(avisos).toHaveLength(2)
      expect(avisos[0].clase).toBe('cancelado_en_secop')
      // El de noviembre sigue entero, con quien lo atendió.
      expect(avisos[1]).toEqual(viejo)
    })

    it('no crecen sin límite', () => {
      expect(MAX_AVISOS_FUENTE).toBe(10)
      const rep = reporte()
      const [r] = rep.registros.filter(x => !bajoElPiso(x.doc.presupuesto_oficial))
      const muchos = Array.from({ length: 12 }, (_, i) => ({
        clase: 'cierre_movido' as const, texto: `viejo ${i}`,
        visto_el: '2026-11-10', atendido_por: null, atendido_en: null,
      }))
      const existentes = new Map([[r.meta.doc_id, {
        ...r.doc, estado: 'presentada', estado_fuente: 'abierto', avisos_fuente: muchos,
      } as unknown as Partial<LicitacionDetectada>]])
      const cancelado = { ...r, doc: { ...r.doc, estado_fuente: 'cancelado' as const } }
      const plan = planearEscritura([cancelado], existentes, ANTES_DE_TODO_CIERRE)
      expect(plan.refrescar[0].patch.avisos_fuente).toHaveLength(10)
    })

    it('sin el día de la corrida, el patch no trae nada del panel', () => {
      // Los callers que solo comparan campos no tienen que inventarse una fecha.
      const p = patchRadarSobreExistente(
        base({ estado_fuente: 'abierto' }),
        { estado_fuente: 'cancelado' } as unknown as LicitacionDetectada)
      expect(p.patch).not.toHaveProperty('avisos_fuente')
      expect(p.patch).not.toHaveProperty('estado_fuente_visto_en')
    })
  })

  // ── Los filtros deciden el NACIMIENTO, no la VIDA (v1.2, 4-dic-2026) ───

  it('un descartado con documento SÍ se refresca', () => {
    const rep = reporte()
    const [r] = rep.registros.filter(x => !bajoElPiso(x.doc.presupuesto_oficial))
    // El documento existe y la fuente trae otro presupuesto.
    const existentes = new Map<string, Partial<LicitacionDetectada>>([
      [r.meta.doc_id, { ...r.doc, presupuesto_oficial: 1 }],
    ])
    const plan = planearEscritura([], existentes, ANTES_DE_TODO_CIERRE, [r])
    expect(plan.refrescar.map(x => x.doc_id)).toEqual([r.meta.doc_id])
    expect(plan.refrescar[0].cambios).toEqual(['presupuesto_oficial'])
    expect(plan.refresco_fuera_de_filtro.refrescados).toBe(1)
    expect(plan.refresco_fuera_de_filtro.sin_cambio).toBe(0)
    expect(plan.refresco_fuera_de_filtro.no_creados).toBe(0)
    // Y lo que importa de verdad: NO nació nada.
    expect(plan.crear).toEqual([])
  })

  it('un descartado SIN documento no se crea, pero queda contado', () => {
    const rep = reporte()
    const [r] = rep.registros.filter(x => !bajoElPiso(x.doc.presupuesto_oficial))
    const plan = planearEscritura([], new Map(), ANTES_DE_TODO_CIERRE, [r])
    expect(plan.crear).toEqual([])
    expect(plan.refrescar).toEqual([])
    expect(plan.refresco_fuera_de_filtro.no_creados).toBe(1)
    // El filtro sigue siendo de NACIMIENTO: ampliarlo es otra decisión, y
    // mientras no se tome, el número está para tomarla.
    expect(plan.refresco_fuera_de_filtro.refrescados).toBe(0)
  })

  it('si existe y viene idéntico, el descartado no escribe', () => {
    const rep = reporte()
    const [r] = rep.registros.filter(x => !bajoElPiso(x.doc.presupuesto_oficial))
    const plan = planearEscritura([], new Map([[r.meta.doc_id, r.doc]]), ANTES_DE_TODO_CIERRE, [r])
    expect(plan.refrescar).toEqual([])
    expect(plan.sin_cambio).toBe(1)
    expect(plan.refresco_fuera_de_filtro.sin_cambio).toBe(1)
  })

  it('EL MISMO doc_id en las dos listas lo resuelve la que calificó', () => {
    // Dos fases del mismo proceso: una en familia y otra fuera. La que no
    // calificó no puede pisar a la que sí, y el documento se escribe UNA vez.
    const rep = reporte()
    const [r] = rep.registros.filter(x => !bajoElPiso(x.doc.presupuesto_oficial))
    const fuera = { ...r, doc: { ...r.doc, objeto: 'LO QUE NO CALIFICÓ' } }
    const existentes = new Map<string, Partial<LicitacionDetectada>>([
      [r.meta.doc_id, { ...r.doc, presupuesto_oficial: 1 }],
    ])
    const plan = planearEscritura([r], existentes, ANTES_DE_TODO_CIERRE, [fuera])
    expect(plan.refrescar).toHaveLength(1)
    expect(plan.refrescar[0].patch.objeto).toBeUndefined()
    expect(plan.refresco_fuera_de_filtro.refrescados).toBe(0)
    expect(plan.refresco_fuera_de_filtro.sin_cambio).toBe(0)
    expect(plan.refresco_fuera_de_filtro.no_creados).toBe(0)
  })

  it('el piso de $20M sigue mandando sobre la lista que SÍ puede nacer', () => {
    // Control de que las dos guardas no se pisan: el fuera de familia no
    // puede colar por la puerta de atrás algo que el piso dejó afuera.
    const rep = reporte()
    const bajo = rep.registros.filter(x => bajoElPiso(x.doc.presupuesto_oficial))
    expect(bajo.length).toBeGreaterThan(0)
    const plan = planearEscritura([], new Map(), ANTES_DE_TODO_CIERRE, bajo)
    expect(plan.crear).toEqual([])
    expect(plan.refresco_fuera_de_filtro.no_creados).toBe(bajo.length)
    expect(plan.excluidos_por_piso.procesos).toBe(0)
  })

  it('mezcla: uno nuevo, uno cambiado y uno igual', () => {
    const rep = reporte()
    const sobrePiso = rep.registros.filter(r => !bajoElPiso(r.doc.presupuesto_oficial))
    expect(sobrePiso.length).toBeGreaterThanOrEqual(3)
    const [a, b, c] = sobrePiso
    const existentes = new Map<string, Partial<LicitacionDetectada>>([
      [b.meta.doc_id, { ...b.doc, presupuesto_oficial: 1 }],   // cambió
      [c.meta.doc_id, c.doc],                                   // igual
    ])
    const plan = planearEscritura([a, b, c], existentes, ANTES_DE_TODO_CIERRE)
    expect(plan.crear.map(x => x.doc_id)).toEqual([a.meta.doc_id])
    expect(plan.refrescar.map(x => x.doc_id)).toEqual([b.meta.doc_id])
    expect(plan.refrescar[0].cambios).toEqual(['presupuesto_oficial'])
    expect(plan.sin_cambio).toBe(1)
  })

  it('los cambios materiales se listan aparte, con su doc', () => {
    const rep = reporte()
    const r0 = rep.registros[0]
    const existentes = new Map<string, Partial<LicitacionDetectada>>([
      [r0.meta.doc_id, { ...r0.doc, modalidad: 'otra' }],
    ])
    const plan = planearEscritura([r0], existentes, ANTES_DE_TODO_CIERRE)
    expect(plan.cambios_materiales).toEqual([{ doc_id: r0.meta.doc_id, campos: ['modalidad'] }])
    expect(plan.refrescar).toEqual([])
  })
})

// ── 4. El registro de la corrida ─────────────────────────────────────────────

describe('registro de la corrida', () => {
  const armar = (escribio: boolean) => {
    const rep = ingerirSecop(Object.values(casos).flatMap(c => c.filas), hash)
    const ventana = ventanaIngesta('2026-11-01', AHORA)
    const resumen = construirResumenCorrida(rep, {
      ejecutada_en: AHORA.toISOString(), modo: 'radar', ventana,
    })
    const volumen = evaluarVolumen(rep.registros.length, ventana)
    const escritura = escribio
      ? { creados: rep.registros.length, refrescados: 0, sin_cambio: 0, cambios_materiales: [] }
      : null
    return {
      ventana,
      registro: construirRegistroCorrida(resumen, volumen, escritura,
        escribio ? ventana.hasta : null, planearEscritura(rep.registros, new Map(), ANTES_DE_TODO_CIERRE).excluidos_por_piso),
    }
  }

  it('lleva el agregado, la guarda, lo escrito y la marca nueva', () => {
    const { registro } = armar(true)
    expect(registro.modo).toBe('radar')
    expect(registro.volumen.procede).toBe(true)
    expect(registro.escritura!.creados).toBeGreaterThan(0)
    expect(registro.marca_nueva).toBe('2026-11-09')
    expect(registro.por_senal).toBeDefined()
    expect(registro.observados).toBeDefined()
    expect(() => JSON.stringify(registro)).not.toThrow()
  })

  it('una corrida DETENIDA también deja registro', () => {
    // Una corrida abortada que no deja rastro es indistinguible de una que no
    // encontró nada.
    const { registro } = armar(false)
    expect(registro.escritura).toBeNull()
    expect(registro.marca_nueva).toBeNull()
    expect(resumenLegible(registro)).toMatch(/NO SE ESCRIBIÓ|creados/)
  })

  it('la marca NO avanza si no se escribió', () => {
    const v = ventanaIngesta('2026-11-01', AHORA)
    expect(marcaSiguiente(v, false, '2026-11-01')).toBe('2026-11-01')
    expect(marcaSiguiente(v, true, '2026-11-01')).toBe('2026-11-09')
  })

  it('la marca sale del `hasta` de la ventana, no del máximo visto', () => {
    // Si saliera del máximo y la corrida no trajo nada, la marca se quedaría
    // clavada re-leyendo lo mismo para siempre.
    const v = { desde: '2026-09-25', hasta: '2026-11-09', solape_dias: 45, primera_corrida: false }
    expect(marcaSiguiente(v, true, null)).toBe('2026-11-09')
  })

  it('el estado del radar acumula, poda el historial y consume la escotilla', () => {
    const { registro } = armar(true)
    let estado = avanzarEstadoRadar(null, registro)
    expect(estado.acumulado.corridas).toBe(1)
    expect(estado.acumulado.creados).toBe(registro.escritura!.creados)
    expect(estado.corridas).toHaveLength(1)
    expect(estado.marca).toBe('2026-11-09')

    // Una corrida detenida suma a lo VISTO y a las detenidas, no a lo escrito.
    const { registro: detenido } = armar(false)
    estado = avanzarEstadoRadar(estado, detenido)
    expect(estado.acumulado.corridas).toBe(2)
    expect(estado.acumulado.corridas_detenidas).toBe(1)
    expect(estado.acumulado.procesos_vistos).toBe(registro.procesos_vistos * 2)
    expect(estado.marca, 'la marca no retrocede ni avanza con una detenida').toBe('2026-11-09')

    // El historial se poda y el acumulado sobrevive.
    for (let i = 0; i < 40; i++) estado = avanzarEstadoRadar(estado, registro)
    expect(estado.corridas).toHaveLength(MAX_CORRIDAS_EN_HISTORIAL)
    expect(estado.acumulado.corridas).toBe(42)

    // La escotilla se consume: autorizar un volcado no autoriza los siguientes.
    const conEscotilla = avanzarEstadoRadar(
      { ...estado, autorizado_manual: true }, registro)
    expect(conEscotilla.autorizado_manual).toBe(false)
  })

  it('el acumulado lleva los tres contadores que se revisan en tres meses', () => {
    const { registro } = armar(true)
    const estado = avanzarEstadoRadar(null, registro)
    expect(estado.acumulado).toHaveProperty('evidencia_sin_texto')
    expect(estado.acumulado).toHaveProperty('observados_habrian_calificado')
    expect(estado.acumulado).toHaveProperty('descartados_con_texto')
    expect(estado.acumulado.evidencia_sin_texto).toBe(registro.evidencia_sin_texto.total)
    // Y el estado inicial arranca todo en cero, sin marca.
    expect(ESTADO_RADAR_INICIAL.marca).toBeNull()
    expect(ESTADO_RADAR_INICIAL.acumulado.corridas).toBe(0)
    // El default acompaña a producción, que lleva 14 desde el principio.
    expect(ESTADO_RADAR_INICIAL.solape_dias).toBe(14)
  })

  it('el resumen legible dice lo que importa en una línea', () => {
    const { registro } = armar(true)
    const s = resumenLegible(registro)
    expect(s).toMatch(/modo radar/)
    // 14 días antes de la marca del 1-nov = 18-oct.
    expect(s).toMatch(/ventana 2026-10-18 → 2026-11-09/)
    expect(s).toMatch(/procesos/)
    expect(s).toMatch(/si \d+ · probable \d+ · no \d+/)
  })
})

describe('completarSiFalta', () => {
  it('llena solo las claves ausentes y dice cuáles', () => {
    const r = completarSiFalta({ a: 1, b: null }, { a: 9, b: 9, c: 3, d: 4 })
    expect(r?.valor).toEqual({ a: 1, b: null, c: 3, d: 4 })
    expect(r?.llenados.sort()).toEqual(['c', 'd'])
  })

  it('`null` NO es una ausencia: es un valor y se respeta', () => {
    // La distinción que sostiene todo el patrón. `null` dice "se miró y no
    // había"; `undefined` dice "nunca se miró".
    expect(completarSiFalta({ a: null }, { a: 'algo' })).toBeNull()
  })

  it('sin nada que llenar devuelve null, y el caller no escribe', () => {
    expect(completarSiFalta({ a: 1 }, { a: 2 })).toBeNull()
  })

  it('no inventa estructura sobre lo que no es un objeto', () => {
    expect(completarSiFalta(null, { a: 1 })).toBeNull()
    expect(completarSiFalta('texto', { a: 1 })).toBeNull()
    expect(completarSiFalta([1], [1, 2])).toBeNull()
  })
})

describe('preservandoLoDePersona', () => {
  it('solo actúa sobre los campos declarados', () => {
    expect(preservandoLoDePersona('objeto', 'viejo', 'nuevo')).toBe('nuevo')
  })

  it('el origen puede LLENAR un hueco', () => {
    const r = preservandoLoDePersona('cronograma',
      { manifestacion: null, cierre: 'a' }, { manifestacion: 'x', cierre: 'b' })
    expect(r).toEqual({ manifestacion: 'x', cierre: 'b' })
  })

  it('pero nunca VACIAR lo que alguien llenó', () => {
    const r = preservandoLoDePersona('cronograma',
      { manifestacion: 'puesta a mano', cierre: 'a' }, { manifestacion: null, cierre: 'b' })
    expect(r).toEqual({ manifestacion: 'puesta a mano', cierre: 'b' })
  })
})

// ── La identidad del documento y el portafolio (3a) ──────────────────────────

describe('resolverPorPortafolio — que la misma licitacion no nazca dos veces', () => {
  // Un registro mínimo: lo único que mira el resolutor es el doc_id, el
  // portafolio y cuántas fases previas arrastra.
  const reg = (doc_id: string, portafolio: string | null, previas: string[] = []) => ({
    doc: {
      radar: {
        senal: 'texto_coincide' as const, terminos: ['x'], vocabulario_version: 'v1.1',
        corrida: 'c1', fase: null, fases_previas: previas, portafolio,
        origen_fecha: 'publicacion' as const,
      },
    } as unknown as LicitacionDetectada,
    meta: { doc_id },
  })
  const vacio = new Set<string>()
  const sinIndice = new Map<string, string>()

  it('EL CASO NORMAL: las dos fases llegan juntas y ninguna existe', () => {
    // Sin esto el arreglo no serviría para lo que importa: cuando una
    // licitación es nueva, sus dos filas llegan en la misma cosecha.
    const manif = reg('secop_A', 'PF-1', [])
    const oferta = reg('secop_B', 'PF-1', ['Manifestación de interés (Menor Cuantía)'])
    const r = resolverPorPortafolio([manif, oferta], vacio, sinIndice)

    expect(r.registros).toHaveLength(1)
    // La IDENTIDAD sale del menor id — estable entre corridas.
    expect(r.registros[0].meta.doc_id).toBe('secop_A')
    // El CONTENIDO sale de la fase mas avanzada.
    expect(r.registros[0].doc.radar?.fases_previas).toHaveLength(1)
    expect(r.fusiones).toEqual([{
      portafolio: 'PF-1', doc_id_descartado: 'secop_B',
      doc_id_destino: 'secop_A', por: 'corrida',
    }])
  })

  it('la identidad NO depende del orden en que la API devolvio las filas', () => {
    const a = reg('secop_A', 'PF-1', [])
    const b = reg('secop_B', 'PF-1', ['Manifestación de interés (Menor Cuantía)'])
    const r1 = resolverPorPortafolio([a, b], vacio, sinIndice)
    const r2 = resolverPorPortafolio([b, a], vacio, sinIndice)
    expect(r1.registros[0].meta.doc_id).toBe(r2.registros[0].meta.doc_id)
    expect(r1.registros[0].doc.radar?.fases_previas)
      .toEqual(r2.registros[0].doc.radar?.fases_previas)
  })

  it('una fase nueva de una licitacion YA GUARDADA va a su documento', () => {
    const oferta = reg('secop_B', 'PF-1', ['Manifestación de interés (Menor Cuantía)'])
    const r = resolverPorPortafolio([oferta], vacio, new Map([['PF-1', 'secop_A']]))
    expect(r.registros[0].meta.doc_id).toBe('secop_A')
    expect(r.fusiones[0]).toMatchObject({ doc_id_descartado: 'secop_B', por: 'existente' })
  })

  it('EL CASO QUE MATABA A LA OTRA OPCION: nacio sin portafolio y despues lo gana', () => {
    // La consulta por portafolio no lo encuentra —no tenía portafolio cuando
    // nació— pero su propio id SÍ existe, así que se actualiza ahí y gana el
    // portafolio. De ahí en adelante las fases siguientes lo encuentran por la
    // primera vía.
    const mismo = reg('secop_A', 'PF-1', [])
    const r = resolverPorPortafolio([mismo], new Set(['secop_A']), sinIndice)
    expect(r.registros).toHaveLength(1)
    expect(r.registros[0].meta.doc_id).toBe('secop_A')
    expect(r.fusiones).toEqual([])
  })

  it('el doc id propio MANDA sobre la consulta por portafolio', () => {
    // Si se preguntara por portafolio primero, esta fila se escribiría en OTRO
    // documento — y la consulta no garantiza cuál devuelve cuando hay dos.
    // Abandonar un documento existente, de forma no determinista, es peor que
    // el duplicado que se arregla.
    const propio = reg('secop_B', 'PF-1', [])
    const r = resolverPorPortafolio(
      [propio], new Set(['secop_B']), new Map([['PF-1', 'secop_A']]))
    expect(r.registros[0].meta.doc_id).toBe('secop_B')
    expect(r.fusiones).toEqual([])
  })

  it('sin portafolio: el caso BASE, no una excepcion', () => {
    // El 9,1 % que no comparte portafolio no se puede agrupar de ninguna
    // manera. Se queda con la identidad de siempre.
    const a = reg('secop_A', null, [])
    const b = reg('secop_B', '', [])
    const r = resolverPorPortafolio([a, b], vacio, sinIndice)
    expect(r.registros.map(x => x.meta.doc_id).sort()).toEqual(['secop_A', 'secop_B'])
    expect(r.fusiones).toEqual([])
  })

  it('portafolios distintos no se mezclan', () => {
    const r = resolverPorPortafolio(
      [reg('secop_A', 'PF-1'), reg('secop_B', 'PF-2')], vacio, sinIndice)
    expect(r.registros).toHaveLength(2)
    expect(r.fusiones).toEqual([])
  })

  it('tres fases del mismo portafolio caen en UN documento', () => {
    const r = resolverPorPortafolio([
      reg('secop_C', 'PF-1', ['a', 'b']),
      reg('secop_A', 'PF-1', []),
      reg('secop_B', 'PF-1', ['a']),
    ], vacio, sinIndice)
    expect(r.registros).toHaveLength(1)
    expect(r.registros[0].meta.doc_id).toBe('secop_A')
    expect(r.registros[0].doc.radar?.fases_previas).toEqual(['a', 'b'])
    expect(r.fusiones).toHaveLength(2)
  })

  it('el destino NUNCA aparece como descartado', () => {
    // El error fácil al escribir esto: reportar descartado el que aporta el
    // contenido en vez del que pierde la identidad. Son cosas distintas.
    const r = resolverPorPortafolio([
      reg('secop_A', 'PF-1', []),
      reg('secop_B', 'PF-1', ['a']),
    ], vacio, sinIndice)
    const destinos = new Set(r.registros.map(x => x.meta.doc_id))
    for (const f of r.fusiones) {
      expect(destinos.has(f.doc_id_descartado), f.doc_id_descartado).toBe(false)
    }
  })

  it('no pierde ni inventa licitaciones', () => {
    const entrada = [
      reg('secop_A', 'PF-1'), reg('secop_B', 'PF-1'),
      reg('secop_C', 'PF-2'), reg('secop_D', null),
    ]
    const r = resolverPorPortafolio(entrada, vacio, sinIndice)
    // 4 filas → 3 licitaciones (PF-1 se fusiona), y las fusiones lo explican.
    expect(r.registros.length + r.fusiones.length).toBe(entrada.length)
  })
})

describe('lotesDePortafolios', () => {
  const reg = (id: string, pf: string | null) => ({
    doc: { radar: { portafolio: pf } } as unknown as LicitacionDetectada,
    meta: { doc_id: id },
  })

  it('el tope es 30, medido contra produccion', () => {
    // Con 31 valores Firestore responde
    // «'IN' supports up to 30 comparison values». No es un numero elegido.
    expect(TOPE_IN_FIRESTORE).toBe(30)
  })

  it('parte en lotes de 30 y no repite', () => {
    const regs = Array.from({ length: 65 }, (_, i) => reg('d' + i, 'PF-' + i))
    const lotes = lotesDePortafolios(regs)
    expect(lotes).toHaveLength(3)
    expect(lotes[0]).toHaveLength(30)
    expect(lotes[2]).toHaveLength(5)
    expect(new Set(lotes.flat()).size).toBe(65)
  })

  it('deduplica: dos fases del mismo portafolio se preguntan una vez', () => {
    const lotes = lotesDePortafolios([reg('a', 'PF-1'), reg('b', 'PF-1'), reg('c', 'PF-2')])
    expect(lotes).toEqual([['PF-1', 'PF-2']])
  })

  it('ignora nulos y vacios — no se consulta por nada', () => {
    expect(lotesDePortafolios([reg('a', null), reg('b', '')])).toEqual([])
  })
})

// ── El piso de presupuesto (3-dic-2026) ─────────────────────────────────────

describe('piso de presupuesto — qué se considera BAJO el piso', () => {
  it('es de $20.000.000', () => {
    expect(PISO_PRESUPUESTO_COP).toBe(20_000_000)
  })

  it('solo un presupuesto CONOCIDO y menor al piso queda bajo él', () => {
    expect(bajoElPiso(19_999_999)).toBe(true)
    expect(bajoElPiso(1)).toBe(true)
    expect(bajoElPiso(20_000_000), 'el piso exacto entra').toBe(false)
    expect(bajoElPiso(564_337_823)).toBe(false)
  })

  it('CLAVE: nulo, cero o ilegible NO quedan bajo el piso — entran', () => {
    // Un `>= PISO` sobre el valor los habría excluido sin avisar.
    expect(bajoElPiso(0)).toBe(false)
    expect(bajoElPiso(null)).toBe(false)
    expect(bajoElPiso(undefined)).toBe(false)
    expect(bajoElPiso(Number.NaN)).toBe(false)
    expect(bajoElPiso(-35_272_818)).toBe(false)
  })
})

describe('piso de presupuesto — de la fila de SECOP al plan de escritura', () => {
  // Fila real de mínima cuantía en el territorio; solo se le cambia el precio.
  const filaBase = caso('minima_limpia')[0]
  const ingerirCon = (precio_base: unknown) =>
    ingerirSecop([{ ...filaBase, precio_base } as FilaSecop], hash)
  /** La misma fila, mudada de departamento: así se prueba el piso por zona. */
  const ingerirEn = (departamento_entidad: string, precio_base: unknown) =>
    ingerirSecop([{ ...filaBase, departamento_entidad, precio_base } as FilaSecop], hash)
  /** ¿Nace? Es la única pregunta que importa: «entrar al radar» = tener doc. */
  const nace = (departamento: string, precio: unknown) => {
    const rep = ingerirEn(departamento, precio)
    const plan = planearEscritura(rep.registros, new Map(), ANTES_DE_TODO_CIERRE)
    return { creados: plan.crear.length, piso: plan.excluidos_por_piso, rep }
  }

  it.each([
    ['ausente', undefined],
    ['nulo', null],
    ['vacío', ''],
    ['cero', '0'],
    ['«No Definido»', 'No Definido'],
    ['ilegible', '12.000.000 COP'],
    ['negativo', '-35272818'],
    ['absurdo', '11111111111111111'],
  ])('CLAVE: con presupuesto %s el proceso SÍ crea documento', (_n, precio) => {
    const rep = ingerirCon(precio)
    expect(rep.registros).toHaveLength(1)
    const plan = planearEscritura(rep.registros, new Map(), ANTES_DE_TODO_CIERRE)
    expect(plan.crear).toHaveLength(1)
    expect(plan.excluidos_por_piso.procesos).toBe(0)
    expect(cuantosCrearia(rep, new Set(), ANTES_DE_TODO_CIERRE)).toBe(1)
  })

  // ── A0 (27-dic-2026): el piso de $80M de Antioquia y el Caribe ───────────
  describe('A0 — la frontera de $80 millones, de la fila al documento', () => {
    const CARIBE_Y_ANTIOQUIA = ['Antioquia', 'Atlántico', 'Bolívar', 'Magdalena',
      'Cesar', 'La Guajira', 'Córdoba', 'Sucre']

    it('$79.999.999 no nace y $80.000.000 sí, departamento por departamento', () => {
      // La prueba de punta a punta de «entran DESDE $80.000.000 (inclusive)»:
      // fila real de SECOP → ingesta → plan de escritura. Lo de arriba del
      // todo (las listas, el Record de pisos) se prueba en `zonasRadar`; esto
      // comprueba que el criterio sobrevive el viaje entero.
      for (const d of CARIBE_Y_ANTIOQUIA) {
        const falta = nace(d, '79999999')
        expect(falta.creados, `${d} 79.999.999`).toBe(0)
        expect(falta.piso.procesos, `${d} contado`).toBe(1)
        expect(falta.piso.por_zona.viaje?.piso_cop, `${d} piso`).toBe(80_000_000)

        const justo = nace(d, '80000000')
        expect(justo.creados, `${d} 80.000.000 — el piso es INCLUSIVE`).toBe(1)
        expect(justo.piso.procesos, `${d} no se cuenta como excluido`).toBe(0)
      }
    })

    it('Bogotá, Cundinamarca y Boyacá no se contagiaron del piso alto', () => {
      for (const d of ['Distrito Capital de Bogotá', 'Cundinamarca', 'Boyacá']) {
        expect(nace(d, '25000000').creados, `${d} 25M`).toBe(1)
        expect(nace(d, '19999999').creados, `${d} 19.999.999`).toBe(0)
      }
    })

    it('en el Caribe, un valor ILEGIBLE nace igual y se cuenta aparte', () => {
      // A0 punto 4: no se descarta por piso lo que no se pudo leer. Si esto se
      // rompiera, cada proceso con el precio mal publicado se perdería sin
      // dejar rastro — y en esa zona son los grandes.
      for (const precio of [null, '0', 'No Definido', '12.000.000 COP']) {
        const r = nace('Antioquia', precio)
        expect(r.creados, String(precio)).toBe(1)
        expect(r.piso.procesos, String(precio)).toBe(0)
        expect(r.piso.valor_por_confirmar, String(precio)).toBe(1)
      }
    })

    it('el excluido del Caribe NO se pierde del reporte de ingesta', () => {
      // El piso es de NACIMIENTO, no de ingesta: el proceso se ve en el
      // reporte (de ahí salen los conteos y el guard de presupuestos
      // inservibles) y solo después se decide no crearlo.
      const r = nace('Córdoba', '30000000')
      expect(r.rep.registros, 'sigue en el reporte').toHaveLength(1)
      expect(r.creados).toBe(0)
      expect(r.piso.por_zona.viaje?.valor_total).toBe(30_000_000)
    })

    it('`cuantosCrearia` cuenta exactamente lo que nace', () => {
      // Hay un test que compara las dos rutas; acá se fija con el piso nuevo,
      // que es donde una de las dos podría quedarse con el piso viejo.
      const bajo = ingerirEn('Antioquia', '79999999')
      expect(cuantosCrearia(bajo, new Set(), ANTES_DE_TODO_CIERRE)).toBe(0)
      const sobre = ingerirEn('Antioquia', '80000000')
      expect(cuantosCrearia(sobre, new Set(), ANTES_DE_TODO_CIERRE)).toBe(1)
    })
  })

  it('con presupuesto conocido menor al piso NO crea documento, y se cuenta', () => {
    const rep = ingerirCon('6000000')
    const plan = planearEscritura(rep.registros, new Map(), ANTES_DE_TODO_CIERRE)
    expect(plan.crear).toEqual([])
    expect(plan.excluidos_por_piso).toEqual({
      procesos: 1,
      valor_total: 6_000_000,
      valor_por_confirmar: 0,
      // A0: el desglose dice CON QUÉ PISO salió cada uno. Sin él, «1 bajo el
      // piso» no distingue un proceso de $6M en Bogotá de uno de $70M en
      // Antioquia, que es justo lo que el piso por zona vino a separar.
      por_zona: { principal: { piso_cop: PISO_PRESUPUESTO_COP, procesos: 1, valor_total: 6_000_000 } },
    })
    expect(cuantosCrearia(rep, new Set(), ANTES_DE_TODO_CIERRE)).toBe(0)
  })

  it('exactamente el piso crea documento', () => {
    const plan = planearEscritura(ingerirCon('20000000').registros, new Map(), ANTES_DE_TODO_CIERRE)
    expect(plan.crear).toHaveLength(1)
    expect(plan.excluidos_por_piso.procesos).toBe(0)
  })

  it('suma procesos y valor de todo lo que dejó afuera', () => {
    const rep = ingerirSecop([
      { ...filaBase, id_del_proceso: 'CO1.REQ.1', precio_base: '6000000' },
      { ...filaBase, id_del_proceso: 'CO1.REQ.2', precio_base: '19999999' },
      { ...filaBase, id_del_proceso: 'CO1.REQ.3', precio_base: '90000000' },
    ] as FilaSecop[], hash)
    const plan = planearEscritura(rep.registros, new Map(), ANTES_DE_TODO_CIERRE)
    expect(plan.crear).toHaveLength(1)
    expect(plan.excluidos_por_piso.procesos).toBe(2)
    expect(plan.excluidos_por_piso.valor_total).toBe(25_999_999)
  })

  it('un documento que YA existe se sigue refrescando aunque esté bajo el piso', () => {
    // El piso impide NACER; no congela lo que ya está en la bandeja.
    const rep = ingerirCon('6000000')
    const r = rep.registros[0]
    const plan = planearEscritura(rep.registros, new Map<string, Partial<LicitacionDetectada>>([
      [r.meta.doc_id, { ...r.doc, presupuesto_oficial: 90_000_000 }],
    ]), ANTES_DE_TODO_CIERRE)
    expect(plan.refrescar.map(x => x.doc_id)).toEqual([r.meta.doc_id])
    expect(plan.excluidos_por_piso.procesos).toBe(0)
  })

  it('el piso no altera el reporte de ingesta: el guard sigue viendo todo', () => {
    // Si se filtrara dentro de la ingesta, el % de presupuestos inservibles
    // subiría artificialmente y podría bloquear la escritura.
    const rep = ingerirCon('6000000')
    expect(rep.registros).toHaveLength(1)
    expect(rep.puede_escribir).toBe(true)
  })
})

describe('piso de presupuesto — cada corrida deja el número', () => {
  const corrida = (escribio: boolean) => {
    const filaBase = caso('minima_limpia')[0]
    const rep = ingerirSecop([
      { ...filaBase, id_del_proceso: 'CO1.REQ.1', precio_base: '6000000' },
      { ...filaBase, id_del_proceso: 'CO1.REQ.3', precio_base: '90000000' },
    ] as FilaSecop[], hash)
    const plan = planearEscritura(rep.registros, new Map(), ANTES_DE_TODO_CIERRE)
    const ventana = ventanaIngesta('2026-11-01', AHORA)
    const resumen = construirResumenCorrida(rep, {
      ejecutada_en: AHORA.toISOString(), modo: 'radar', ventana,
    })
    const escritura = escribio
      ? { creados: 1, refrescados: 0, sin_cambio: 0, cambios_materiales: [] }
      : null
    return construirRegistroCorrida(resumen, evaluarVolumen(1, ventana), escritura,
      null, plan.excluidos_por_piso)
  }

  it('en el registro, en el historial y en la línea legible', () => {
    const registro = corrida(true)
    expect(registro.excluidos_por_piso).toEqual({
      procesos: 1,
      valor_total: 6_000_000,
      valor_por_confirmar: 0,
      por_zona: { principal: { piso_cop: PISO_PRESUPUESTO_COP, procesos: 1, valor_total: 6_000_000 } },
    })
    expect(resumenLegible(registro))
      .toContain('bajo el piso: 1 ($ 6.000.000) — principal (piso $ 20.000.000) 1')
    const estado = avanzarEstadoRadar(null, registro)
    expect(estado.corridas[0].excluidos_por_piso).toEqual(registro.excluidos_por_piso)
    expect(estado.ultima_corrida!.excluidos_por_piso.procesos).toBe(1)
  })

  it('una corrida detenida también lo deja', () => {
    const estado = avanzarEstadoRadar(null, corrida(false))
    expect(estado.corridas[0].escribio).toBe(false)
    expect(estado.corridas[0].excluidos_por_piso?.procesos).toBe(1)
  })
})

describe('cuarta exclusión (11, 7-dic-2026) — los que nacen vencidos', () => {
  // El día de la corrida de estas pruebas. Las fixtures cierran el 2025-01-24,
  // así que para está corrida todas nacen vencidas salvo las que fijan fecha.
  const HOY = '2026-12-07'
  const base = caso('minima_limpia')[0]
  const fila = (extra: Record<string, unknown>) =>
    ({ ...base, precio_base: '90000000', ...extra }) as FilaSecop
  const ingerir = (...filas: FilaSecop[]) => ingerirSecop(filas, hash)

  it('CLAVE: cierre ya pasado al detectarlo → NO se crea documento, y se cuenta', () => {
    const rep = ingerir(fila({ fecha_de_recepcion_de: '2026-10-08T00:00:00.000' }))
    expect(rep.registros).toHaveLength(1)
    const plan = planearEscritura(rep.registros, new Map(), HOY)
    expect(plan.crear).toEqual([])
    expect(plan.nacieron_vencidas).toEqual({
      procesos: 1, valor_total: 90_000_000, dia_corrida: HOY,
    })
    // Y NO se le carga al piso: el proceso vale 90 millones.
    expect(plan.excluidos_por_piso.procesos).toBe(0)
  })

  it('el cierre del MISMO día sí crea: se pudo trabajar, aunque fuera por horas', () => {
    const rep = ingerir(fila({ fecha_de_recepcion_de: HOY + 'T00:00:00.000' }))
    const plan = planearEscritura(rep.registros, new Map(), HOY)
    expect(plan.crear).toHaveLength(1)
    expect(plan.nacieron_vencidas.procesos).toBe(0)
  })

  it('sin fecha de cierre SI crea: la ausencia de dato no prueba que está vencido', () => {
    const rep = ingerir(fila({ fecha_de_recepcion_de: undefined }))
    const plan = planearEscritura(rep.registros, new Map(), HOY)
    expect(plan.crear).toHaveLength(1)
    expect(plan.nacieron_vencidas.procesos).toBe(0)
  })

  it('la guarda de volumen cuenta LO MISMO que se va a escribir', () => {
    const rep = ingerir(
      fila({ id_del_proceso: 'CO1.REQ.A', fecha_de_recepcion_de: '2026-10-08T00:00:00.000' }),
      fila({ id_del_proceso: 'CO1.REQ.B', fecha_de_recepcion_de: '2027-02-01T00:00:00.000' }),
    )
    const plan = planearEscritura(rep.registros, new Map(), HOY)
    expect(cuantosCrearia(rep, new Set(), HOY)).toBe(plan.crear.length)
    expect(plan.crear).toHaveLength(1)
  })

  it('bajo el piso Y nacido vencido se cuenta UNA vez, en los vencidos', () => {
    // Partición exacta: `crear + piso + vencidas` suma los candidatos nuevos.
    const rep = ingerir(fila({
      precio_base: '6000000', fecha_de_recepcion_de: '2026-10-08T00:00:00.000',
    }))
    const plan = planearEscritura(rep.registros, new Map(), HOY)
    expect(plan.crear).toEqual([])
    expect(plan.nacieron_vencidas.procesos).toBe(1)
    expect(plan.excluidos_por_piso.procesos).toBe(0)
  })

  it('CLAVE: no crear NO es borrar — el que ya existe se sigue refrescando', () => {
    // El límite declarado de está exclusión: los documentos que el radar ya
    // creó vencidos no se arreglan no-creandolos. Siguen vivos y el radar
    // sigue leyendoles el estado de la fuente.
    const rep = ingerir(fila({ fecha_de_recepcion_de: '2026-10-08T00:00:00.000' }))
    const r = rep.registros[0]
    const existentes = new Map<string, Partial<LicitacionDetectada>>([
      [r.meta.doc_id, { ...r.doc, estado_fuente: 'abierto' }],
    ])
    const plan = planearEscritura(rep.registros, existentes, HOY)
    expect(plan.nacieron_vencidas.procesos).toBe(0)
    expect(plan.crear).toEqual([])
    expect(plan.refrescar.length + plan.sin_cambio).toBe(1)
  })

  it('en cero por construcción cuando no hay candidatos nuevos', () => {
    expect(planearEscritura([], new Map(), HOY).nacieron_vencidas)
      .toEqual({ procesos: 0, valor_total: 0, dia_corrida: HOY })
  })

  it('solo mira el CIERRE, no la manifestación: eso sería una inferencia', () => {
    // Lo que la fuente dice es la FASE; que la puerta de manifestación ya
    // cerró se SIGUE de ella, no está escrito en el dato. Y el mapeo deja
    // `cronograma.manifestacion` en null siempre. CATAM entró con la
    // manifestación ya corrida por fuera del panel: no crear por inferencia
    // habría perdido justo ese caso.
    expect(naceVencido(null, HOY)).toBe(false)
    expect(naceVencido(undefined, HOY)).toBe(false)
    expect(naceVencido('no es una fecha', HOY)).toBe(false)
    expect(naceVencido('2026-12-06T23:00:00-05:00', HOY)).toBe(true)
    expect(naceVencido('2026-12-07T00:00:00-05:00', HOY)).toBe(false)
  })

  it('a las 7 p.m. de Bogotá el día UTC ya cambió, y el conteo no se mueve', () => {
    // 2026-12-07T19:00:00-05:00 es 2026-12-08T00:00 en UTC. Leído en UTC, el
    // cierre parecería del día siguiente; leido en Bogotá es de hoy.
    expect(naceVencido('2026-12-07T19:00:00-05:00', '2026-12-08')).toBe(true)
    expect(naceVencido('2026-12-07T19:00:00-05:00', HOY)).toBe(false)
  })

  it('queda en el registro de la corrida y en la línea legible', () => {
    const rep = ingerir(fila({ fecha_de_recepcion_de: '2026-10-08T00:00:00.000' }))
    const plan = planearEscritura(rep.registros, new Map(), HOY)
    const ventana = ventanaIngesta('2026-11-01', AHORA)
    const resumen = construirResumenCorrida(rep, {
      ejecutada_en: AHORA.toISOString(), modo: 'radar', ventana,
    })
    const registro = construirRegistroCorrida(resumen, evaluarVolumen(0, ventana),
      { creados: 0, refrescados: 0, sin_cambio: 0, cambios_materiales: [] },
      null, plan.excluidos_por_piso, plan.refresco_fuera_de_filtro,
      plan.nacieron_vencidas)
    expect(registro.nacieron_vencidas).toEqual(plan.nacieron_vencidas)
    expect(resumenLegible(registro))
      .toContain('nacieron vencidos (cierre pasado al 2026-12-07), no creados: 1')
    const estado = avanzarEstadoRadar(null, registro)
    expect(estado.ultima_corrida!.nacieron_vencidas!.procesos).toBe(1)
  })
})

describe('dos fases del mismo proceso en la misma corrida', () => {
  const reg = (doc_id: string, publicacion: string | null, fase: string, cierre: string) => ({
    doc: {
      cronograma: { publicacion, cierre },
      radar: { fase, fases_previas: [], portafolio: 'PF-9' },
    } as unknown as LicitacionDetectada,
    meta: { doc_id },
  })
  const pliego = reg('secop_A', '2026-11-03', 'Presentación de observaciones', '2026-11-26')
  const manif = reg('secop_B', '2026-11-18', 'Manifestación de interés (Menor Cuantía)', '2026-11-27')
  const oferta = reg('secop_C', '2026-11-24', 'Presentación de oferta', '2026-11-28')

  it('la fase vieja no vuelve a escribir sobre el documento: gana la última publicada', () => {
    // El documento nació con la fila del pliego, así que esa fila «ya existe»
    // por su propio id. Sin colapsar, escribían las dos y la fecha oscilaba.
    for (const entrada of [[pliego, manif, oferta], [oferta, manif, pliego]]) {
      const r = resolverPorPortafolio(
        entrada, new Set(['secop_A']), new Map([['PF-9', 'secop_A']]))
      expect(r.registros).toHaveLength(1)
      expect(r.registros[0].meta.doc_id).toBe('secop_A')
      expect(r.registros[0].doc.radar?.fase).toBe('Presentación de oferta')
    }
  })

  it('una fase todavía en borrador no le gana a la publicada', () => {
    const borrador = reg('secop_D', null, 'Presentación de oferta', '2026-12-30')
    const r = resolverPorPortafolio(
      [pliego, borrador], new Set(['secop_A']), new Map([['PF-9', 'secop_A']]))
    expect(r.registros[0].doc.radar?.fase).toBe('Presentación de observaciones')
  })

  it('la fase actual se refresca; la de nacimiento no', () => {
    expect(CAMPOS_REFRESCABLES).toContain('fase_actual')
    expect(CAMPOS_PROTEGIDOS).toContain('radar')
  })
})

/**
 * El refresco borraba la fecha de manifestación escrita a mano (27-dic-2026).
 *
 * `preservandoLoDePersona` la rescataba del documento viejo y
 * `fechasATimestamp` la volvía a poner en `null` tres líneas después, en el
 * camino de refresco de `functions-radar/src/index.ts`. Las pruebas no lo
 * veían porque comparaban ISO contra ISO sin pasar por el conversor.
 */
describe('la fecha de manifestación sobrevive al refresco', () => {
  // Un doble de `Timestamp`: lo que `preservandoLoDePersona` rescata del
  // documento existente NO es una cadena ISO.
  const ts = (iso: string) => ({ __ts: iso })
  const aTs = (iso: string) => ts(iso)

  it('fechasATimestamp deja pasar un Timestamp ya convertido', () => {
    const patch = {
      cronograma: {
        publicacion: '2026-12-01T05:00:00.000Z',
        manifestacion: ts('2027-01-06T22:00:00.000Z'),
        sorteo: null,
        cierre: '2027-01-08T19:00:00.000Z',
        adjudicacion: null,
      },
    }
    const salida = fechasATimestamp(patch as never, aTs)
    expect(salida.cronograma.manifestacion).toEqual(ts('2027-01-06T22:00:00.000Z'))
    // Y lo que sí era ISO se convirtió.
    expect(salida.cronograma.cierre).toEqual(ts('2027-01-08T19:00:00.000Z'))
    expect(salida.cronograma.sorteo).toBeNull()
  })

  it('el camino completo (preservar → convertir) conserva la fecha', () => {
    const antes = {
      publicacion: ts('2026-12-01T05:00:00.000Z'),
      manifestacion: ts('2027-01-06T22:00:00.000Z'),
      sorteo: null, cierre: ts('2027-01-08T19:00:00.000Z'), adjudicacion: null,
    }
    // Lo que trae el mapeo de `p6dx`: nunca la manifestación.
    const delOrigen = {
      publicacion: '2026-12-01T05:00:00.000Z',
      manifestacion: null, sorteo: null,
      cierre: '2027-01-09T19:00:00.000Z', adjudicacion: null,
    }
    const preservado = preservandoLoDePersona('cronograma', antes, delOrigen)
    const escrito = fechasATimestamp({ cronograma: preservado } as never, aTs)
    expect(escrito.cronograma.manifestacion).toEqual(ts('2027-01-06T22:00:00.000Z'))
    expect(escrito.cronograma.cierre).toEqual(ts('2027-01-09T19:00:00.000Z'))
  })
})

/**
 * EL CRONOGRAMA GUARDADO ESTÁ EN `Timestamp`; EL MAPEADO, EN ISO.
 *
 * Comparar los dos tal cual daba siempre «distinto», así que `cronograma` salía
 * como cambio en CADA refresco de CADA documento y la corrida reescribía
 * cientos de documentos idénticos todos los días. Hallado el 27-dic-2026 al
 * ampliar el refresco a los que ya salieron de la ventana.
 */
describe('una fecha es un instante, no una envoltura', () => {
  const comoTimestamp = (iso: string) => ({
    _seconds: Math.floor(Date.parse(iso) / 1000),
    _nanoseconds: (Date.parse(iso) % 1000) * 1e6,
  })

  it('reconoce las tres formas que circulan', () => {
    const iso = '2027-01-08T19:00:00.000Z'
    const ms = Date.parse(iso)
    expect(enMilisegundos(iso)).toBe(ms)
    expect(enMilisegundos(comoTimestamp(iso))).toBe(ms)
    expect(enMilisegundos({ toMillis: () => ms })).toBe(ms)
    expect(enMilisegundos({ seconds: ms / 1000, nanoseconds: 0 })).toBe(ms)
  })

  it('un texto cualquiera NO se lee como fecha', () => {
    for (const v of ['MANTENIMIENTO', '', 'CO1.NTC.1', null, undefined, 7, {}, []]) {
      expect(enMilisegundos(v), JSON.stringify(v)).toBeNull()
    }
  })

  it('CLAVE: el mismo cronograma guardado y mapeado NO es un cambio', () => {
    const base = docDe('minima_limpia')
    const iso = base.cronograma.cierre
    expect(typeof iso).toBe('string')
    const guardado = {
      ...base,
      cronograma: {
        ...base.cronograma,
        publicacion: comoTimestamp(base.cronograma.publicacion as string),
        cierre: comoTimestamp(iso as string),
      },
    }
    const p = patchRadarSobreExistente(guardado as never, base)
    expect(p.cambios).not.toContain('cronograma')
    expect(p.patch.cronograma).toBeUndefined()
  })

  it('y una fecha que SÍ se movió se sigue viendo', () => {
    const base = docDe('minima_limpia')
    const guardado = {
      ...base,
      cronograma: {
        ...base.cronograma,
        cierre: comoTimestamp('2027-01-08T19:00:00.000Z'),
      },
    }
    const movido = {
      ...base,
      cronograma: { ...base.cronograma, cierre: '2027-01-15T19:00:00.000Z' },
    }
    const p = patchRadarSobreExistente(guardado as never, movido)
    expect(p.cambios).toContain('cronograma')
    expect(p.patch.cronograma?.cierre).toBe('2027-01-15T19:00:00.000Z')
  })

  it('CLAVE: el origen no BORRA un cierre que alguien ya tenía', () => {
    // Hay filas del origen sin cierre —en régimen especial son comunes—, y sin
    // la guarda el refresco se llevaba el cierre leído del portal.
    const base = docDe('minima_limpia')
    const guardado = {
      ...base,
      cronograma: { ...base.cronograma, cierre: comoTimestamp('2027-01-08T19:00:00.000Z') },
    }
    const sinCierre = { ...base, cronograma: { ...base.cronograma, cierre: null } }
    const p = patchRadarSobreExistente(guardado as never, sinCierre)
    expect(p.cambios).not.toContain('cronograma')
  })
})

/**
 * EL REFRESCO DE LOS VIVOS FUERA DE LA VENTANA.
 *
 * Medido contra producción el 27-dic-2026: 16 procesos que SECOP da por
 * cancelados seguían vivos en el Radar porque su publicación ya no cae en
 * ninguna ventana. Ver `portafoliosParaRefrescar`.
 */
describe('qué portafolios hay que releer', () => {
  const HOY = '2026-12-27'
  const ts = (iso: string) => ({ _seconds: Date.parse(iso) / 1000, _nanoseconds: 0 })
  const vivo = (extra: Record<string, unknown> = {}) => ({
    id_secop: 'CO1.REQ.1', estado: 'detectada',
    radar: { portafolio: 'PF-1' },
    cronograma: { cierre: ts('2027-01-22T19:00:00.000Z') },
    ...extra,
  })
  const mapa = (docs: Record<string, unknown>) =>
    new Map(Object.entries(docs)) as never

  it('entra el vivo con cierre futuro que no cosechó la ventana', () => {
    const s = portafoliosParaRefrescar(mapa({ a: vivo() }), HOY)
    expect(s.portafolios).toEqual(['PF-1'])
    expect(s.candidatos).toBe(1)
    expect(s.recortados).toBe(0)
  })

  it('no se pide dos veces lo que la cosecha de hoy ya trajo', () => {
    const s = portafoliosParaRefrescar(mapa({ a: vivo() }), HOY, new Set(['PF-1']))
    expect(s.portafolios).toEqual([])
  })

  it('queda fuera lo que ya no está en juego', () => {
    for (const estado of ['descartada', 'adjudicada', 'perdida', 'desierta'] as const) {
      const s = portafoliosParaRefrescar(mapa({ a: vivo({ estado }) }), HOY)
      expect(s.portafolios, estado).toEqual([])
    }
  })

  it('queda fuera lo que cerró hace mucho, y entra lo recién cerrado', () => {
    const viejo = vivo({ cronograma: { cierre: ts('2026-09-01T19:00:00.000Z') } })
    expect(portafoliosParaRefrescar(mapa({ a: viejo }), HOY).portafolios).toEqual([])
    // Dentro de la gracia: el resultado se publica DESPUÉS del cierre.
    const reciente = vivo({ cronograma: { cierre: ts('2026-12-10T19:00:00.000Z') } })
    expect(portafoliosParaRefrescar(mapa({ a: reciente }), HOY).portafolios).toEqual(['PF-1'])
  })

  it('sin cierre entra, y va al final de la fila', () => {
    const s = portafoliosParaRefrescar(mapa({
      sin: vivo({ radar: { portafolio: 'PF-SIN' }, cronograma: { cierre: null } }),
      con: vivo({ radar: { portafolio: 'PF-CON' } }),
    }), HOY)
    expect(s.portafolios).toEqual(['PF-CON', 'PF-SIN'])
  })

  it('atiende primero al que cierra antes', () => {
    const s = portafoliosParaRefrescar(mapa({
      z: vivo({ radar: { portafolio: 'PF-TARDE' },
        cronograma: { cierre: ts('2027-03-01T19:00:00.000Z') } }),
      a: vivo({ radar: { portafolio: 'PF-YA' },
        cronograma: { cierre: ts('2026-12-29T19:00:00.000Z') } }),
    }), HOY)
    expect(s.portafolios).toEqual(['PF-YA', 'PF-TARDE'])
  })

  it('el que nació del botón no se relee: no tiene identificador del dato abierto', () => {
    const s = portafoliosParaRefrescar(mapa({ a: vivo({ id_secop: '' }) }), HOY)
    expect(s.portafolios).toEqual([])
  })

  it('sin portafolio no hay por dónde preguntar', () => {
    const s = portafoliosParaRefrescar(mapa({ a: vivo({ radar: {} }) }), HOY)
    expect(s.portafolios).toEqual([])
  })

  it('un portafolio repetido se pide una sola vez', () => {
    const s = portafoliosParaRefrescar(mapa({ a: vivo(), b: vivo() }), HOY)
    expect(s.portafolios).toEqual(['PF-1'])
  })

  it('el tope recorta y lo DICE', () => {
    const docs: Record<string, unknown> = {}
    for (let i = 0; i < 10; i++) {
      docs[`d${i}`] = vivo({ radar: { portafolio: `PF-${i}` } })
    }
    const s = portafoliosParaRefrescar(mapa(docs), HOY, new Set(), 4)
    expect(s.portafolios).toHaveLength(4)
    expect(s.candidatos).toBe(10)
    expect(s.recortados).toBe(6)
  })
})

describe('la consulta de la relectura', () => {
  it('pregunta por portafolio y SIN filtro de fecha', () => {
    const u = new URL(urlPorPortafolios(['CO1.BDOS.1', 'CO1.BDOS.2']))
    const where = u.searchParams.get('$where') ?? ''
    expect(where).toBe("id_del_portafolio in('CO1.BDOS.1','CO1.BDOS.2')")
    expect(where).not.toContain('fecha_de_publicacion')
    expect(where).not.toContain('departamento_entidad')
    expect(u.searchParams.get('$limit')).toBe(String(LIMITE_RELECTURA))
  })

  it('parte la lista en lotes que caben en una URL', () => {
    const muchos = Array.from({ length: 250 }, (_, i) => `PF-${i}`)
    const lotes = lotesDeRelectura(muchos)
    expect(lotes.map(l => l.length)).toEqual([100, 100, 50])
    expect(lotes.flat()).toEqual(muchos)
  })
})
