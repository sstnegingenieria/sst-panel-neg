/**
 * Clasificación híbrida del radar y léxico de NEG (B.1b) — contra fixtures
 * reales y contra el JSON del léxico. Sin red, igual que los de B.1.
 *
 * Lo que fija este archivo:
 *  · el tokenizador es parte del contrato del léxico (otro tokenizador = otro
 *    léxico, y las métricas medidas dejarían de significar lo que dicen);
 *  · los cuatro casos de la tabla de clasificación, y que el CÓDIGO manda
 *    sobre el texto;
 *  · el hueco MEDIDO de la regla: los 3 procesos que NEG ganó con código
 *    presente y fuera de las familias salen `no`, y quedan CONTADOS como
 *    descartados-con-texto-coincidente;
 *  · la cadena de fechas, con las filas reales de cada eslabón;
 *  · que solo se persiste `si` y `probable`, y que los `no` dejan número.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createHash } from 'node:crypto'
import { CLAVES_FAMILIAS_AJENAS } from '../filtroObjeto'
import FIXTURES from './fixtures/secop.p6dx-8zbt.json'
import VOCABULARIO_JSON from '../../../../functions/scripts/vocabulario-neg-v1.2.json'

/**
 * Los 9 términos que NO salieron de la derivación (andenes, 27-dic-2026).
 * Se listan acá, y no se leen del JSON, a propósito: así el test compara dos
 * fuentes en vez de confirmarse a sí mismo.
 */
const TERMINOS_MANUALES = [
  'ANDEN', 'ANDENES', 'SARDINEL', 'SARDINELES', 'BORDILLO', 'BORDILLOS',
  'SENDERO PEATONAL', 'SENDEROS PEATONALES', 'PEATONALIZACION',
]
import {
  TERMINOS_NEG, VOCABULARIO_NEG_VERSION, FRECUENCIAS_NEG, CAMPOS_JSON_VOCABULARIO,
  PALABRAS_FUNCIONALES, LARGO_MINIMO_PALABRA,
  normalizarObjeto, terminosDelObjeto, coincideVocabulario,
  coincideTelecomAlturas, TERMINOS_TELECOM_ALTURAS,
  terminosVigentes, versionVocabularioVigente, construirSemillaVocabularioNeg,
  type RegistroVocabularioNeg,
} from '../../../types/sigp/vocabularioNeg'
import {
  clasificarProceso, sePersiste, VEREDICTOS_PERSISTIBLES,
  CODIGOS_ACEPTADOS_NEG, digitosCategoria, categoriasSecundarias, origenEnSecundarios,
  fechaReferencia, colapsarPorProceso, mapearProceso, ingerirSecop,
  construirResumenCorrida, CAMPO_SECOP, texto,
  CLASES_CON_ADJUDICACION_NEG, CATALOGO_UNSPC_NEG, FAMILIAS_RUP_NEG,
  origenCodigoNeg, esDepartamentoObservado, DEPARTAMENTOS_OBSERVADOS,
  estadoFuenteDe, familiaRup,
  CLASES_FUERA_DE_ALCANCE_NEG, claseFueraDeAlcance,
  type FilaSecop,
} from '../secopMapeo'
import { ESTADOS_FUENTE_SECOP } from '../../../types/sigp/licitacion'

const hash = (s: string) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8)
type Caso = { consulta: string; filas: FilaSecop[] }
const casos = FIXTURES.casos as unknown as Record<string, Caso>
const caso = (k: string): FilaSecop[] => {
  const c = casos[k]
  if (!c) throw new Error(`fixture ausente: ${k}`)
  return c.filas
}
const una = (k: string): FilaSecop => caso(k)[0]

let fetchOriginal: typeof globalThis.fetch
beforeAll(() => {
  fetchOriginal = globalThis.fetch
  globalThis.fetch = (() => {
    throw new Error('ningún test de este archivo puede tocar la red')
  }) as unknown as typeof globalThis.fetch
})
afterAll(() => { globalThis.fetch = fetchOriginal })

// ── El léxico ────────────────────────────────────────────────────────────────

describe('léxico de NEG — el documento versionado', () => {
  it('trae los 52 términos (43 derivados + 9 manuales), únicos y normalizados', () => {
    expect(TERMINOS_NEG).toHaveLength(52)
    expect(new Set(TERMINOS_NEG).size).toBe(52)
    for (const t of TERMINOS_NEG) {
      expect(t, t).toBe(normalizarObjeto(t))
      expect(t.length, t).toBeGreaterThanOrEqual(LARGO_MINIMO_PALABRA)
    }
    expect(VOCABULARIO_NEG_VERSION).toBe('v1.2')
  })

  it('cada término DERIVADO trae su frecuencia medida, y ninguna es inventada', () => {
    // Siguen siendo 48: el respaldo de la derivación no se poda cuando un
    // término sale del léxico (ver `semillaVocabulario.test.ts`).
    expect(Object.keys(FRECUENCIAS_NEG)).toHaveLength(48)
    for (const t of TERMINOS_NEG) {
      if (TERMINOS_MANUALES.includes(t)) continue   // ver el test siguiente
      const f = FRECUENCIAS_NEG[t]
      expect(f, t).toBeDefined()
      expect(f.pos, t).toBeGreaterThanOrEqual(8)   // el corte de la derivación
      expect(f.lift, t).toBeGreaterThanOrEqual(10)
      expect(f.fondo, t).toBeGreaterThanOrEqual(0)
    }
  })

  it('los términos MANUALES no fingen estar medidos, y dicen quién los puso', () => {
    // La honestidad del registro: el recall del 83 % fuera de muestra se midió
    // sobre el léxico DERIVADO. Si los agregados a mano viajaran mezclados con
    // una frecuencia inventada, esa cifra pasaría a decir algo que nadie
    // comprobó. Por eso van en campo aparte, SIN frecuencia, con su propia
    // medición y con el nombre de quien lo decidió.
    const manual = VOCABULARIO_JSON.agregados_manuales?.v1_2
    expect(manual).toBeDefined()
    expect(manual.terminos).toEqual([...TERMINOS_MANUALES])
    expect(manual.decidido_por).toBeTruthy()
    expect(manual.motivo).toBeTruthy()
    expect(manual.medicion).toBeTruthy()
    // Lo medido y DESCARTADO también queda: es la parte que se olvida.
    expect(manual.descartado).toMatch(/ESPACIO PUBLICO/)
    for (const t of TERMINOS_MANUALES) {
      expect(FRECUENCIAS_NEG[t], t).toBeUndefined()
      expect(TERMINOS_NEG, t).toContain(t)
      expect(t, t).toBe(normalizarObjeto(t))
    }
  })

  it('NO contiene nombres de cliente ni de lugar: eso es a quién y dónde, no qué', () => {
    const prohibidos = ['PALACIO', 'REGISTRADURIA', 'ICBF', 'TUNJA', 'HUILA', 'CAUCA', 'BOGOTA']
    for (const p of prohibidos) {
      expect(TERMINOS_NEG.some(t => t.split(' ').includes(p)), p).toBe(false)
    }
    // Y están registrados como excluidos, con su motivo.
    expect(VOCABULARIO_JSON.excluidos.clientes_y_lugares).toContain('ICBF')
    expect(VOCABULARIO_JSON.excluidos.motivo_clientes_y_lugares).toMatch(/cafetería|clientela/)
  })

  it('NO contiene la forma del contrato: precios unitarios fijos no es un trabajo', () => {
    for (const p of ['PRECIOS', 'UNITARIOS', 'FIJOS', 'FORMULA', 'REAJUSTE']) {
      expect(TERMINOS_NEG.some(t => t.split(' ').includes(p)), p).toBe(false)
    }
    expect(VOCABULARIO_JSON.excluidos.forma_contractual).toContain('PRECIOS UNITARIOS')
  })

  it('el JSON declara su derivación, sus métricas y sus limitaciones', () => {
    expect(VOCABULARIO_JSON.derivacion).toMatch(/16\.807|16807/)
    expect(VOCABULARIO_JSON.metricas.corpus_positivo).toBe(395)
    expect(VOCABULARIO_JSON.metricas.validacion_independiente).toMatch(/83\s?%/)
    // La limitación que importa: lo que el léxico NO puede hacer.
    expect(VOCABULARIO_JSON.limitaciones).toMatch(/V1\.30171706/)
    expect(VOCABULARIO_JSON.limitaciones).toMatch(/Antioquia/)
  })

  it('GUARDA ANTI-OMISIÓN: la semilla escribe todos los campos del JSON', () => {
    // El defecto del `limitaciones` omitido en el criterio del semáforo fue
    // invisible porque el script construía el documento por su cuenta.
    const claves = Object.keys(VOCABULARIO_JSON).sort()
    expect(claves).toEqual([...CAMPOS_JSON_VOCABULARIO].sort())
  })
})

describe('semilla de configuracion/vocabulario_neg', () => {
  const ahora = { seconds: 1, nanoseconds: 0 } as never

  it('copia el JSON campo por campo, sin reescribir nada', () => {
    const s = construirSemillaVocabularioNeg('uid-giovanny', ahora)
    const v = s.versiones[VOCABULARIO_NEG_VERSION]
    expect(s.version_actual).toBe('v1.2')
    expect(v.definicion).toBe(VOCABULARIO_JSON.definicion)
    expect(v.derivacion).toBe(VOCABULARIO_JSON.derivacion)
    expect(v.limitaciones).toBe(VOCABULARIO_JSON.limitaciones)
    expect(v.metricas).toEqual(VOCABULARIO_JSON.metricas)
    expect(v.excluidos).toEqual(VOCABULARIO_JSON.excluidos)
    expect(v.terminos).toEqual([...TERMINOS_NEG])
    expect(v.autor_uid).toBe('uid-giovanny')
    expect(v.vigente_hasta).toBeNull()
  })

  it('la versión vigente del documento gana sobre la empaquetada', () => {
    const reg: RegistroVocabularioNeg = {
      versiones: {
        'v2.0': {
          vigente_desde: ahora, vigente_hasta: null, definicion: 'x', derivacion: 'y',
          metricas: {}, excluidos: {}, limitaciones: 'z', autor_uid: 'u',
          terminos: ['CARPINTERIA METALICA'],
        },
      },
      version_actual: 'v2.0',
    }
    expect(terminosVigentes(reg)).toEqual(['CARPINTERIA METALICA'])
    expect(versionVocabularioVigente(reg)).toBe('v2.0')
  })

  it('sin documento DEGRADA al léxico empaquetado, y lo DICE', () => {
    // Un radar que se apaga porque falta un doc de configuración es un radar
    // apagado; pero el reporte no puede mentir sobre con qué criterio midió.
    expect(terminosVigentes(null)).toEqual(TERMINOS_NEG)
    expect(versionVocabularioVigente(null)).toBe('v1.2 (empaquetada)')
    expect(versionVocabularioVigente({ versiones: {}, version_actual: 'v9' }))
      .toBe('v1.2 (empaquetada)')
  })

  it('un documento con la versión vacía también degrada', () => {
    const reg = {
      versiones: {
        'v1.2': {
          vigente_desde: ahora, vigente_hasta: null, definicion: '', derivacion: '',
          metricas: {}, excluidos: {}, limitaciones: '', autor_uid: '', terminos: [],
        },
      },
      version_actual: 'v1.2',
    } as RegistroVocabularioNeg
    expect(terminosVigentes(reg)).toEqual(TERMINOS_NEG)
  })
})

// ── El tokenizador es parte del contrato ────────────────────────────────────

describe('tokenizador', () => {
  it('normaliza sin tildes, en mayúsculas y sin puntuación', () => {
    expect(normalizarObjeto('Adecuación, mantenimiento (y más).'))
      .toBe('ADECUACION MANTENIMIENTO Y MAS')
    expect(normalizarObjeto(null)).toBe('')
  })

  it('produce unigramas y bigramas, y descarta funcionales y palabras cortas', () => {
    const t = terminosDelObjeto('MANTENIMIENTO DE LAS CUBIERTAS')
    expect(t.has('MANTENIMIENTO')).toBe(true)
    expect(t.has('CUBIERTAS')).toBe(true)
    expect(t.has('MANTENIMIENTO CUBIERTAS')).toBe(true)   // 'DE'/'LAS' no cuentan
    expect(t.has('LAS')).toBe(false)
    expect(t.has('DE')).toBe(false)
  })

  it('los bigramas son los que dan precisión: ADECUACION sola es ambigua', () => {
    // 'ADECUACION' aparece en 285 procesos del fondo; 'ADECUACIONES LOCATIVAS'
    // en 11 de 16.807. La precisión vive en los pares.
    expect(FRECUENCIAS_NEG['ADECUACION'].fondo).toBeGreaterThan(200)
    expect(FRECUENCIAS_NEG['ADECUACIONES LOCATIVAS'].fondo).toBeLessThan(20)
    expect(TERMINOS_NEG.filter(t => t.includes(' ')).length).toBeGreaterThan(20)
  })

  it('las palabras funcionales son las mismas que usó la derivación', () => {
    for (const p of ['PARA', 'DONDE', 'OBJETO', 'VIGENCIA', 'UBICADAS']) {
      expect(PALABRAS_FUNCIONALES).toContain(p)
      expect(terminosDelObjeto(`MANTENIMIENTO ${p} CUBIERTAS`).has(p)).toBe(false)
    }
  })

  it('reconoce el objeto REAL de un proceso que NEG ganó', () => {
    const f = caso('ganados_neg_sin_codigo')[0]
    const r = coincideVocabulario(texto(f, CAMPO_SECOP.objeto))
    expect(r.coincide).toBe(true)
    expect(r.terminos.length).toBeGreaterThan(0)
    // Y dice CUÁLES: un `probable` sin términos no es auditable.
    expect(r.terminos.every(t => TERMINOS_NEG.includes(t))).toBe(true)
  })

  it('no reconoce lo que NEG no hace', () => {
    for (const objeto of [
      'SUMINISTRO DE REFRIGERIOS PARA LOS ASISTENTES AL EVENTO',
      'RENOVACION DE LICENCIAS DE SOFTWARE ANTIVIRUS',
      'PRESTACION DE SERVICIOS PROFESIONALES DE APOYO JURIDICO',
      'COMPRA DE PAPELERIA Y UTILES DE OFICINA',
    ]) {
      expect(coincideVocabulario(objeto).coincide, objeto).toBe(false)
    }
  })
})

// ── La tabla de clasificación ────────────────────────────────────────────────

describe('clasificarProceso — los cuatro casos de la tabla', () => {
  const OBJ_NEG = 'MANTENIMIENTO Y ADECUACION DE LA INFRAESTRUCTURA FISICA DE LA SEDE'
  // Pieza NEUTRA a propósito: el léxico de NEG no la reconoce Y el filtro por
  // objeto no la toca. Antes era «suministro de refrigerios», que dejó de ser
  // neutra cuando la familia `alimentos` entró al filtro — y entonces estas
  // pruebas del CÓDIGO empezaron a fallar por el OBJETO, que no es lo suyo.
  const OBJ_AJENO = 'SUMINISTRO DE PAPELERIA Y UTILES DE OFICINA PARA LA ENTIDAD'

  it('código en familia -> SI, confianza alta', () => {
    const c = clasificarProceso('V1.72101500', OBJ_AJENO, TERMINOS_NEG)
    expect(c.veredicto).toBe('si')
    expect(c.senal).toBe('codigo_en_familia')
    expect(c.familia).toBe('familia_neg')
  })

  it('código presente y fuera -> NO', () => {
    const c = clasificarProceso('V1.90101600', OBJ_AJENO, TERMINOS_NEG)
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('codigo_fuera_de_familia')
    expect(c.descartado_con_texto_coincidente).toBe(false)
  })

  it('sin código y el texto coincide -> PROBABLE, con los términos', () => {
    const c = clasificarProceso(null, OBJ_NEG, TERMINOS_NEG)
    expect(c.veredicto).toBe('probable')
    expect(c.senal).toBe('texto_coincide')
    expect(c.familia).toBe('sin_clasificar')
    expect(c.terminos.length).toBeGreaterThan(0)
  })

  it('sin código y el texto no coincide -> NO', () => {
    const c = clasificarProceso(null, OBJ_AJENO, TERMINOS_NEG)
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('sin_codigo_ni_texto')
    expect(c.terminos).toEqual([])
  })

  it('EL CÓDIGO MANDA: el texto no puede sobreponerse a un código fuera', () => {
    // Si el texto pudiera ganarle al código, un proceso de otra familia
    // entraría por la palabra MANTENIMIENTO.
    //
    // El objeto de este caso decía «DEL SOFTWARE» hasta v1.1. Ahora SOFTWARE
    // es un término de BLOQUEO y el texto ya no coincide, así que el ejemplo
    // dejó de servir para lo que el test prueba: se cambió el OBJETO, no la
    // expectativa. El caso vetado se prueba aparte, abajo.
    const c = clasificarProceso('V1.81112200', 'MANTENIMIENTO DE EQUIPOS E INFRAESTRUCTURA FISICA DEL EDIFICIO', TERMINOS_NEG)
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('codigo_fuera_de_familia')
    // Pero NO se pierde la discrepancia: queda contada.
    expect(c.descartado_con_texto_coincidente).toBe(true)
    expect(c.bloqueado_por).toBeNull()
  })

  it('un término de BLOQUEO no es lo mismo que «ni código ni texto»', () => {
    // Objeto real de la cola: coincide por ADECUACION y no es trabajo de NEG.
    // Si esto cayera en `sin_codigo_ni_texto` el documento afirmaría que el
    // texto no dijo nada — y dijo algo, se le respondió.
    const c = clasificarProceso(
      null,
      'MANTENIMIENTO PREVENTIVO Y CORRECTIVO DE HARDWARE Y SOFTWARE CON LA ADECUACION DE EQUIPOS',
      TERMINOS_NEG)
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('texto_vetado')
    expect(c.bloqueado_por).toBe('SOFTWARE')
    // La evidencia de qué palabra lo trajo hasta acá NO se borra.
    expect(c.terminos).toContain('ADECUACION')
    // Y no contamina el contador de discrepancias del código: no hubo código.
    expect(c.descartado_con_texto_coincidente).toBe(false)
  })

  it('un bloqueo que no cambió nada NO se reporta como veto', () => {
    // El caso de Giovanny entraba por REALIZAR ACTIVIDADES, que v1.1 ya quitó
    // del léxico. Hoy NINGÚN término lo reconoce: el bloqueo por SOFTWARE
    // llega cuando ya no hay nada que bloquear. Marcarlo como vetado le
    // atribuiría al negativo un acierto que no tuvo — y la medición de si los
    // negativos sirven se haría sobre un número inflado.
    const c = clasificarProceso(
      null,
      'BRINDAR SOPORTE, MANTENIMIENTO INTEGRAL Y REALIZAR ACTIVIDADES DE DESARROLLO EN EL SOFTWARE SIAF',
      TERMINOS_NEG)
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('sin_codigo_ni_texto')
    expect(c.terminos).toEqual([])
    // El bloqueo SÍ queda registrado: no se reporta como veto, no se oculta.
    expect(c.bloqueado_por).toBe('SOFTWARE')
  })

  it('los negativos se INYECTAN, igual que los términos', () => {
    // Si solo se inyectaran los términos, un documento más nuevo clasificaría
    // con sus palabras y con los bloqueos del bundle: dos versiones del léxico
    // decidiendo en la misma corrida.
    const objeto = 'MANTENIMIENTO DE CUBIERTAS DEL POLIDEPORTIVO MUNICIPAL'
    expect(clasificarProceso(null, objeto, TERMINOS_NEG).senal).toBe('texto_coincide')
    const c = clasificarProceso(null, objeto, TERMINOS_NEG, undefined, ['POLIDEPORTIVO'])
    expect(c.senal).toBe('texto_vetado')
    expect(c.bloqueado_por).toBe('POLIDEPORTIVO')
  })

  it('solo `si` y `probable` se persisten', () => {
    expect(VEREDICTOS_PERSISTIBLES).toEqual(['si', 'probable'])
    expect(sePersiste('si')).toBe(true)
    expect(sePersiste('probable')).toBe(true)
    expect(sePersiste('no')).toBe(false)
  })
})

describe('las tres CLASES con adjudicación probada (B.1c)', () => {
  it('el criterio de inclusión es la evidencia: tres clases, no tres segmentos', () => {
    expect(CLASES_CON_ADJUDICACION_NEG).toEqual(['V1.301717', 'V1.311628', 'V1.831018'])
    // Clase = 6 dígitos. Si alguien metiera el segmento (2) o la familia (4),
    // entraría el sector entero: medido, 532 procesos en 2025 contra 69.
    for (const c of CLASES_CON_ADJUDICACION_NEG) {
      expect(c.replace('V1.', ''), c).toHaveLength(6)
    }
    expect(CATALOGO_UNSPC_NEG.familias).toBe(FAMILIAS_RUP_NEG)
    expect(CATALOGO_UNSPC_NEG.clases).toBe(CLASES_CON_ADJUDICACION_NEG)
  })

  it('clase SIN que el léxico diga nada: entra por evidencia, con señal aparte', () => {
    // Los 24 de ferretería pura de 2025: NEG ganó bajo ese código, así que
    // entran; pero el texto no habla de mantenimiento y eso queda marcado.
    const c = clasificarProceso('V1.31162800', 'ELEMENTOS DE ENCIERRO PARA EL CENTRO',
      TERMINOS_NEG, { departamento: 'Cundinamarca' })
    expect(c.veredicto).toBe('si')
    expect(c.senal).toBe('codigo_en_clase_sin_texto')
    expect(c.origen_codigo).toBe('clase')
    expect(c.terminos).toEqual([])
  })

  it('una COMPRA en una clase donde NEG ya ganó no se descarta: queda por verificar', () => {
    for (const objeto of [
      'ADQUISICION DE ELEMENTOS DE ENCIERRO',
      'SUMINISTRO DE FERRETERIA PARA EL MANTENIMIENTO DE LA INFRAESTRUCTURA FISICA',
    ]) {
      const c = clasificarProceso('V1.31162800', objeto, TERMINOS_NEG,
        { departamento: 'Cundinamarca' })
      expect(c.veredicto, objeto).toBe('probable')
      expect(c.senal, objeto).toBe('objeto_por_verificar')
    }
    // Fuera de esas clases, la misma compra sale.
    const otra = clasificarProceso('V1.72101500',
      'SUMINISTRO DE FERRETERIA PARA EL MANTENIMIENTO DE LA INFRAESTRUCTURA FISICA',
      TERMINOS_NEG, { departamento: 'Cundinamarca' })
    expect(otra.senal).toBe('objeto_fuera_de_alcance')
  })

  it('clase CON el léxico de acuerdo: señal distinta, para poder separarlos', () => {
    const c = clasificarProceso('V1.31162800',
      'FERRETERIA PARA EL MANTENIMIENTO DE LA INFRAESTRUCTURA FISICA',
      TERMINOS_NEG, { departamento: 'Cundinamarca' })
    expect(c.veredicto).toBe('si')
    expect(c.senal).toBe('codigo_en_clase_con_texto')
    expect(c.terminos.length).toBeGreaterThan(0)
  })

  it('la familia del RUP conserva su señal: el aporte de B.1c es medible aparte', () => {
    const c = clasificarProceso('V1.72101500', 'MANTENIMIENTO DE SEDES', TERMINOS_NEG,
      { departamento: 'Cundinamarca' })
    expect(c.senal).toBe('codigo_en_familia')
    expect(c.origen_codigo).toBe('familia')
  })

  it('NO entra el segmento ni la familia de esas clases: solo la clase', () => {
    // 30 / 3017 son vidrio y muebles en general; 31 / 3116, herrajes enteros;
    // 83 / 8310, servicios públicos. Entra 301717, no 3017 ni 30.
    for (const ajeno of ['V1.30101500', 'V1.31160000', 'V1.83110000', 'V1.30171500']) {
      const c = clasificarProceso(ajeno, 'SUMINISTRO', TERMINOS_NEG, { departamento: 'Cundinamarca' })
      expect(c.veredicto, ajeno).toBe('no')
      expect(c.origen_codigo, ajeno).toBeNull()
    }
    expect(origenCodigoNeg('V1.3017')).toBeNull()
    expect(origenCodigoNeg('V1.301717')).toBe('clase')
    expect(origenCodigoNeg('V1.30171706')).toBe('clase')
  })

  it('con las filas REALES: desde el 4-dic-2026 entran LOS TRES ganados', () => {
    // Este caso es el que mejor muestra lo que cambió. Son tres contratos que
    // NEG GANÓ de verdad; los tres califican por código. Hasta el 3-dic-2026
    // entraban dos, y el de Boyacá se quedaba fuera del territorio y solo se
    // contaba. Con Boyacá dentro del radar, entra también.
    const filas = caso('ganados_neg_fuera_de_familia')
    expect(filas).toHaveLength(3)
    const rep = ingerirSecop(filas, hash)
    expect(rep.procesos_vistos).toBe(3)
    expect(rep.por_senal.codigo_fuera_de_familia).toBe(0)
    expect(rep.procesos).toBe(3)
    const porClase = rep.por_senal.codigo_en_clase_con_texto + rep.por_senal.codigo_en_clase_sin_texto
    expect(porClase).toBe(3)
    // Y ya no hay nada «dejado pasar» en este caso: cero fuera de territorio.
    expect(rep.descartes.fuera_de_territorio).toBe(0)
    expect(rep.observados.total).toBe(0)
    expect(rep.observados.habrian_calificado).toBe(0)
  })

  it('los 3 que ganó SIN código entran como PROBABLE', () => {
    const filas = caso('ganados_neg_sin_codigo')
    // 6 filas para 3 procesos: multi-adjudicación otra vez (trampa 9).
    expect(filas.length).toBeGreaterThan(3)
    const rep = ingerirSecop(filas, hash)
    expect(rep.procesos_vistos).toBe(3)
    expect(rep.por_veredicto.probable).toBe(3)
    expect(rep.procesos).toBe(3)
    expect(rep.descartes.total).toBe(0)
    for (const r of rep.registros) {
      expect(r.meta.clasificacion.senal).toBe('texto_coincide')
      expect(r.doc.categoria_unspsc).toBeNull()
    }
  })
})

describe('los que entran por evidencia sin que el texto lo diga', () => {
  const ferreteriaPura = (i: number): FilaSecop => ({
    ...una('minima_limpia'),
    id_del_proceso: `CO1.REQ.FERR${i}`,
    codigo_principal_de_categoria: 'V1.31162800',
    descripci_n_del_procedimiento: 'ELEMENTOS DE ENCIERRO PARA EL CENTRO',
  })

  it('se persisten, con su señal, y el reporte los SEPARA con muestra', () => {
    const rep = ingerirSecop([ferreteriaPura(1), ferreteriaPura(2)], hash)
    expect(rep.procesos).toBe(2)                         // entran
    expect(rep.por_senal.codigo_en_clase_sin_texto).toBe(2)
    expect(rep.por_senal.codigo_en_clase_con_texto).toBe(0)
    expect(rep.evidencia_sin_texto.total).toBe(2)
    expect(rep.evidencia_sin_texto.ejemplos).toHaveLength(2)
    expect(rep.evidencia_sin_texto.ejemplos[0].categoria).toBe('V1.31162800')
    // La identidad que importa: el total del bloque es el de la señal.
    expect(rep.evidencia_sin_texto.total).toBe(rep.por_senal.codigo_en_clase_sin_texto)
  })

  it('la muestra está acotada aunque sean muchos', () => {
    const muchas = Array.from({ length: 30 }, (_, i) => ferreteriaPura(i))
    const rep = ingerirSecop(muchas, hash)
    expect(rep.evidencia_sin_texto.total).toBe(30)
    expect(rep.evidencia_sin_texto.ejemplos).toHaveLength(10)
  })

  it('EL DOCUMENTO guarda por qué entró: la pregunta de los tres meses', () => {
    // Sin esto, "¿alguno de los que entraron por clase sin texto se trabajó?"
    // solo se podría responder con la muestra de 10 del registro de la corrida.
    const rep = ingerirSecop([ferreteriaPura(7)], hash)
    const doc = rep.registros[0].doc
    expect(doc.radar.senal).toBe('codigo_en_clase_sin_texto')
    expect(doc.radar.terminos).toEqual([])
    expect(doc.radar.vocabulario_version).toBe('v1.2')
    expect(doc.radar.corrida, 'lo sella el escritor, no el mapeo').toBeNull()
  })

  it('un probable guarda los términos que lo trajeron', () => {
    const rep = ingerirSecop(caso('ganados_neg_sin_codigo'), hash)
    const doc = rep.registros[0].doc
    expect(doc.radar.senal).toBe('texto_coincide')
    expect(doc.radar.terminos.length).toBeGreaterThan(0)
  })

  it('la versión del léxico inyectada queda en el documento', () => {
    const rep = ingerirSecop(caso('ganados_neg_sin_codigo'), hash, {
      terminos: ['MANTENIMIENTO'], vocabulario_version: 'v2.0 (documento)',
    })
    expect(rep.registros[0].doc.radar.vocabulario_version).toBe('v2.0 (documento)')
  })
})

describe('estado_fuente — lo que la ENTIDAD dice del proceso (4-dic-2026)', () => {
  const conEstado = (crudo: string | undefined): FilaSecop => ({
    ...una('minima_limpia'),
    ...(crudo === undefined ? {} : { estado_del_procedimiento: crudo }),
  })

  it('traduce los nueve valores medidos del dataset', () => {
    const esperado: Record<string, string> = {
      'Seleccionado': 'seleccionado', 'Publicado': 'publicado',
      'Evaluación': 'evaluacion', 'Cancelado': 'cancelado',
      'Borrador': 'borrador', 'Abierto': 'abierto', 'Aprobado': 'aprobado',
      'En aprobación': 'en_aprobacion', 'Suspendido': 'suspendido',
    }
    expect(Object.keys(esperado)).toHaveLength(ESTADOS_FUENTE_SECOP.length)
    for (const [crudo, limpio] of Object.entries(esperado)) {
      expect(estadoFuenteDe(crudo), crudo).toBe(limpio)
    }
  })

  it('tolera las tildes perdidas, que es la trampa que ya costó una medición', () => {
    expect(estadoFuenteDe('EVALUACION')).toBe('evaluacion')
    expect(estadoFuenteDe('evaluación')).toBe('evaluacion')
    expect(estadoFuenteDe('  Cancelado  ')).toBe('cancelado')
    expect(estadoFuenteDe('en aprobacion')).toBe('en_aprobacion')
  })

  it('un valor nuevo o ausente da null, NO un «desconocido» inventado', () => {
    // Si SECOP agrega un décimo estado, el campo dice la verdad —no se pudo
    // leer— en vez de meterlo al vocabulario como si se hubiera medido.
    expect(estadoFuenteDe('Reformulado')).toBeNull()
    expect(estadoFuenteDe('')).toBeNull()
    expect(estadoFuenteDe(null)).toBeNull()
    expect(estadoFuenteDe(undefined)).toBeNull()
  })

  it('el documento que nace lleva el estado de la fuente', () => {
    const rep = ingerirSecop([conEstado('Cancelado')], hash)
    expect(rep.registros).toHaveLength(1)
    expect(rep.registros[0].doc.estado_fuente).toBe('cancelado')
    // Y el estado de NEG nace donde siempre: en detectada, intacto.
    expect(rep.registros[0].doc.estado).toBe('detectada')
  })

  it('las fixtures REALES ya traen la columna, y se lee', () => {
    // `minima_limpia` es una fila real del dataset: trae 'Seleccionado'.
    // Vale fijarlo, porque es la prueba de que la columna existe en el origen
    // y no solo en el `Record` de arriba.
    const rep = ingerirSecop([una('minima_limpia')], hash)
    expect(rep.registros[0].doc.estado_fuente).toBe('seleccionado')
  })

  it('sin la columna, el documento nace con null y no se rompe', () => {
    const sinColumna = { ...una('minima_limpia') } as Record<string, unknown>
    delete sinColumna.estado_del_procedimiento
    const rep = ingerirSecop([sinColumna as FilaSecop], hash)
    expect(rep.registros[0].doc.estado_fuente).toBeNull()
  })
})

describe('la frontera de territorio, con Boyacá y Antioquia dentro (4-dic-2026)', () => {
  it('ya no quedan departamentos OBSERVADOS, y la lista vacía es a propósito', () => {
    // Antioquia y Boyacá eran los dos únicos. Entraron al radar, así que la
    // lista quedó vacía. El mecanismo NO se borró: sirve para el próximo
    // departamento que alguien quiera mirar sin abrir.
    expect(DEPARTAMENTOS_OBSERVADOS).toEqual([])
    expect(esDepartamentoObservado('antioquia')).toBe(false)
    expect(esDepartamentoObservado('BOYACA')).toBe(false)
    expect(esDepartamentoObservado('Cundinamarca')).toBe(false)
  })

  it('el territorio se aplica DESPUÉS de clasificar: por eso hay qué contar', () => {
    // Al revés no habría nada que medir — y lo que se mide es exactamente
    // "qué estamos dejando pasar". El departamento de la prueba es INVENTADO
    // desde A0 (27-dic-2026): los tres reales que ocuparon este lugar en tres
    // semanas se fueron mudando de lista y rompieron el test cada vez sin que
    // nada estuviera mal. Un lugar que no existe no lo puede activar nadie.
    const c = clasificarProceso('V1.72101500', 'MANTENIMIENTO DE CUBIERTAS', TERMINOS_NEG,
      { departamento: 'Departamento del Sol' })
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('fuera_de_territorio')
    expect(c.habria_calificado).toBe(true)
    expect(c.origen_codigo).toBe('familia')   // la señal previa se conserva
    expect(c.motivo_admision).toBe('fuera_del_territorio')   // el porqué, aparte
  })

  it('lo que NO habría calificado igual no cuenta como pérdida', () => {
    const c = clasificarProceso('V1.90101600', 'SUMINISTRO DE REFRIGERIOS', TERMINOS_NEG,
      { departamento: 'Departamento del Sol' })
    expect(c.senal).toBe('fuera_de_territorio')
    expect(c.habria_calificado).toBe(false)
  })

  it('BOYACÁ Y ANTIOQUIA YA NO SE MARCAN FUERA', () => {
    // El corazón de la corrección. Si alguien revierte `DEPARTAMENTOS_NEG`
    // sin darse cuenta, cae acá.
    for (const d of ['Boyacá', 'Antioquia', 'boyaca', 'ANTIOQUIA']) {
      const c = clasificarProceso('V1.72101500', 'MANTENIMIENTO DE CUBIERTAS',
        TERMINOS_NEG, { departamento: d })
      expect(c.veredicto, d).toBe('si')
      expect(c.senal, d).not.toBe('fuera_de_territorio')
      expect(c.habria_calificado, d).toBe(false)
    }
  })

  it('en el territorio nada se marca fuera', () => {
    for (const d of ['Distrito Capital de Bogotá', 'Cundinamarca', 'distrito capital de bogota',
      'Boyacá', 'Antioquia']) {
      const c = clasificarProceso('V1.72101500', 'MANTENIMIENTO DE SEDES', TERMINOS_NEG, { departamento: d })
      expect(c.veredicto, d).toBe('si')
      expect(c.habria_calificado, d).toBe(false)
    }
  })

  it('un departamento vacío o ausente NO se trata como fuera de territorio', () => {
    // 'No Definido' llega como centinela y el mapeo lo deja en ''. Descartar
    // por eso sería perder procesos del territorio por un dato que falta.
    for (const d of [undefined, '']) {
      const c = clasificarProceso('V1.72101500', 'MANTENIMIENTO DE SEDES', TERMINOS_NEG,
        d === undefined ? undefined : { departamento: d })
      expect(c.veredicto).toBe('si')
    }
    const r = ingerirSecop(caso('departamento_no_definido'), hash)
    expect(r.por_senal.fuera_de_territorio).toBe(0)
  })
})

// ── La cadena de fechas ──────────────────────────────────────────────────────

describe('cadena de fechas: publicación -> recepción de ofertas -> marcada', () => {
  it('con publicación, gana la publicación', () => {
    const r = fechaReferencia(una('minima_limpia'))
    expect(r.origen).toBe('publicacion')
    expect(r.iso).toBe('2025-01-20T05:00:00.000Z')
  })

  it('SIN publicación pero con recepción, entra por la recepción', () => {
    const f = una('precio_base_negativo')
    expect(CAMPO_SECOP['cronograma.publicacion'] in f).toBe(false)
    const r = fechaReferencia(f)
    expect(r.origen).toBe('recepcion_de_ofertas')
    expect(r.iso).toBe('2022-06-01T05:00:00.000Z')
    expect(mapearUnaCon(f).meta.origen_fecha).toBe('recepcion_de_ofertas')
  })

  it('sin NINGUNA fecha, entra MARCADA — no desaparece', () => {
    const f = una('sin_fecha_publicacion')
    const r = fechaReferencia(f)
    expect(r.iso).toBeNull()
    expect(r.origen).toBe('ninguna')
    const reg = mapearUnaCon(f)
    expect(reg.meta.origen_fecha).toBe('ninguna')
    expect(reg.doc.cronograma.publicacion).toBeNull()
    expect(reg.doc.cronograma.cierre).toBeNull()
    expect(reg.doc.id_secop).not.toBe('')      // el proceso sigue existiendo
  })

  it('`fecha_de_ultima_publicaci` NUNCA entra en la cadena', () => {
    // Está vacía en las 3.785 filas sin publicación: un respaldo que nunca
    // tiene dato es peor que no tenerlo, porque se cita como si existiera.
    const f: FilaSecop = {
      id_del_proceso: 'CO1.REQ.X', descripci_n_del_procedimiento: 'MANTENIMIENTO ADECUACION',
      fecha_de_ultima_publicaci: '2026-10-01T00:00:00.000',
    }
    expect(fechaReferencia(f)).toEqual({ iso: null, origen: 'ninguna' })
  })

  it('el cierre del cronograma sale de la recepción de ofertas', () => {
    const f = caso('ganados_neg_fuera_de_familia')
      .find(x => CAMPO_SECOP['cronograma.cierre'] in x)!
    const { procesos } = colapsarPorProceso([f])
    const reg = mapearProceso(procesos[0], hash)!
    expect(reg.doc.cronograma.cierre).not.toBeNull()
    expect(new Date(reg.doc.cronograma.cierre!).getTime())
      .toBeGreaterThanOrEqual(new Date(reg.doc.cronograma.publicacion!).getTime())
  })
})

function mapearUnaCon(f: FilaSecop) {
  const { procesos } = colapsarPorProceso([f])
  const r = mapearProceso(procesos[0], hash)
  if (!r) throw new Error('el mapeo devolvió null')
  return r
}

// ── El agregado de la corrida ────────────────────────────────────────────────

describe('agregado de la corrida', () => {
  it('cuadra: vistos = persistidos + descartados, y los no dejan número', () => {
    const todas = Object.values(casos).flatMap(c => c.filas)
    const rep = ingerirSecop(todas, hash)
    expect(rep.procesos_vistos).toBe(rep.procesos + rep.descartes.total)
    expect(rep.por_veredicto.si + rep.por_veredicto.probable + rep.por_veredicto.no)
      .toBe(rep.procesos_vistos)
    // La identidad del struct de descartes cierra con los CUATRO motivos.
    // TODOS los cubos, no solo los que los fixtures llenan hoy: la identidad
    // escrita a medias se cumple por casualidad, y deja de avisar justo
    // cuando aparece un descarte de la clase que falta.
    expect(rep.descartes.codigo_fuera_de_familia + rep.descartes.sin_codigo_ni_texto
      + rep.descartes.texto_vetado
      + rep.descartes.clase_excluida
      + rep.descartes.objeto_fuera_de_alcance
      + rep.descartes.fuera_de_territorio).toBe(rep.descartes.total)
    // Y las señales cuadran con los vistos.
    const sumaSenales = Object.values(rep.por_senal).reduce((a, b) => a + b, 0)
    expect(sumaSenales).toBe(rep.procesos_vistos)
    expect(rep.registros.every(r => sePersiste(r.meta.clasificacion.veredicto))).toBe(true)
  })

  it('LA IDENTIDAD con un VETADO de verdad adentro', () => {
    // El test de arriba vigila la identidad y pasó con ella ROTA: cuando
    // agregué la señal `texto_vetado` sumé a `total` sin darle cubo, y ningún
    // fixture producía un vetado. Un invariante con test puede estar roto
    // esperando datos reales — este es el fixture que faltaba.
    const vetado: FilaSecop = {
      ...una('minima_limpia'),
      id_del_proceso: 'VETADO-001',
      referencia_del_proceso: 'VETADO-001',
      codigo_principal_de_categoria: 'UNSPECIFIED',
      // Ojo con el objeto: 'MANTENIMIENTO Y ADECUACION' produce el bigrama
      // MANTENIMIENTO ADECUACION, que ES un termino del lexico — o sea FUERTE,
      // y la regla nueva lo deja entrar. Para que haya veto hacen falta solo
      // palabras SUELTAS.
      //
      // Y desde el filtro por objeto hace falta algo mas: que el objeto NO
      // caiga en una familia ajena, porque esa puerta se evalua ANTES. El
      // objeto real de la cola del 13-nov era 'ADECUACION DE EQUIPOS DE
      // COMPUTO Y SOFTWARE DE LA ENTIDAD' y hoy sale por `computo`, no por
      // veto — asi que se recorto a la parte que el veto sigue atrapando. El
      // software solo es NEGATIVO del lexico, nunca familia ajena.
      descripci_n_del_procedimiento:
        'ADECUACION DE SOFTWARE DE LA ENTIDAD',
    } as FilaSecop

    const rep = ingerirSecop([...Object.values(casos).flatMap(c => c.filas), vetado], hash)
    expect(rep.descartes.texto_vetado, 'el fixture tiene que producir un vetado')
      .toBeGreaterThan(0)
    // TODOS los cubos, no solo los que los fixtures llenan hoy: la identidad
    // escrita a medias se cumple por casualidad, y deja de avisar justo
    // cuando aparece un descarte de la clase que falta.
    expect(rep.descartes.codigo_fuera_de_familia + rep.descartes.sin_codigo_ni_texto
      + rep.descartes.texto_vetado
      + rep.descartes.clase_excluida
      + rep.descartes.objeto_fuera_de_alcance
      + rep.descartes.fuera_de_territorio).toBe(rep.descartes.total)
    expect(rep.procesos_vistos).toBe(rep.procesos + rep.descartes.total)
    const sumaSenales = Object.values(rep.por_senal).reduce((a, b) => a + b, 0)
    expect(sumaSenales).toBe(rep.procesos_vistos)
    // El desglose por familia es un desglose, no un cubo aparte: tiene que
    // sumar EXACTAMENTE el cubo plano. Si divergen, uno de los dos miente y el
    // reporte de la corrida deja de poder auditarse.
    const sumaFamilias = Object.values(rep.descartes.objeto_fuera_por_familia)
      .reduce((a, b) => a + b, 0)
    expect(sumaFamilias).toBe(rep.descartes.objeto_fuera_de_alcance)
    // Y las catorce familias están sembradas en cero, salieran o no.
    expect(Object.keys(rep.descartes.objeto_fuera_por_familia).sort())
      .toEqual([...CLAVES_FAMILIAS_AJENAS].sort())
  })

  it('cuenta los negativos IGNORADOS, que no son descartes', () => {
    // Un negativo que pierde contra un término fuerte describe un proceso que
    // SÍ entró. Es la única medición posible de si la regla de bloqueo sirve:
    // lo que un negativo tapa no llega a ninguna pantalla.
    const ignorado: FilaSecop = {
      ...una('minima_limpia'),
      id_del_proceso: 'IGNORADO-001',
      referencia_del_proceso: 'IGNORADO-001',
      codigo_principal_de_categoria: 'UNSPECIFIED',
      descripci_n_del_procedimiento:
        'MANTENIMIENTO DE LA INFRAESTRUCTURA FISICA Y DEL SOFTWARE DE LA SEDE',
    } as FilaSecop

    const rep = ingerirSecop([ignorado], hash)
    expect(rep.descartes.negativos_ignorados).toBe(1)
    // Y NO se contó como descarte: entró.
    expect(rep.descartes.total).toBe(0)
    expect(rep.procesos).toBe(1)
  })

  it('reporta con qué versión del léxico clasificó', () => {
    const rep = ingerirSecop(caso('minima_limpia'), hash)
    expect(rep.vocabulario_version).toBe('v1.2')
    const rep2 = ingerirSecop(caso('minima_limpia'), hash, {
      terminos: ['OTRA COSA'], vocabulario_version: 'v2.0 (documento)',
    })
    expect(rep2.vocabulario_version).toBe('v2.0 (documento)')
  })

  it('el léxico inyectado SE USA: con una lista vacía nada es probable', () => {
    const rep = ingerirSecop(caso('ganados_neg_sin_codigo'), hash, { terminos: [] })
    expect(rep.por_veredicto.probable).toBe(0)
    expect(rep.descartes.sin_codigo_ni_texto).toBe(3)
    expect(rep.procesos).toBe(0)
  })

  it('el resumen de la corrida lleva los conteos y la ventana', () => {
    const todas = Object.values(casos).flatMap(c => c.filas)
    const rep = ingerirSecop(todas, hash)
    const resumen = construirResumenCorrida(rep, {
      ejecutada_en: '2026-11-09T18:00:00.000Z',
      modo: 'radar',
      ventana: { desde: '2026-09-25', hasta: '2026-11-09', solape_dias: 45 },
    })
    expect(resumen.procesos_vistos).toBe(rep.procesos_vistos)
    expect(resumen.persistidos).toBe(rep.procesos)
    expect(resumen.descartes).toEqual(rep.descartes)
    expect(resumen.ventana.solape_dias).toBe(45)
    expect(resumen.modo).toBe('radar')
    expect(resumen.vocabulario_version).toBe('v1.2')
    // Es serializable tal cual: va a un documento.
    expect(() => JSON.stringify(resumen)).not.toThrow()
  })

  it('una corrida sin nada no inventa conteos', () => {
    const rep = ingerirSecop([], hash)
    expect(rep.procesos_vistos).toBe(0)
    expect(rep.descartes.total).toBe(0)
    expect(rep.descartes.ejemplos_con_texto_coincidente).toEqual([])
    expect(rep.puede_escribir).toBe(true)
  })

  it('la muestra de descartes está acotada: no se guarda un corpus entero', () => {
    // Código fuera de familia (y fuera de las clases) pero con texto de NEG:
    // el caso que el contador vigila.
    const base: FilaSecop = {
      ...una('minima_limpia'),
      codigo_principal_de_categoria: 'V1.81112200',
      descripci_n_del_procedimiento: 'MANTENIMIENTO DE EQUIPOS E INFRAESTRUCTURA FISICA',
    }
    const muchas: FilaSecop[] = []
    for (let i = 0; i < 40; i++) muchas.push({ ...base, id_del_proceso: `CO1.REQ.FAKE${i}` })
    const rep = ingerirSecop(muchas, hash)
    expect(rep.descartes.codigo_fuera_de_familia).toBe(40)
    expect(rep.descartes.con_texto_coincidente).toBe(40)
    expect(rep.descartes.ejemplos_con_texto_coincidente).toHaveLength(10)

    // 4-dic-2026: los 40 siguen siendo descartes para NACER —la cifra de
    // arriba no se movió— y además quedan disponibles para REFRESCAR un
    // documento que ya exista. Las dos listas son disjuntas.
    expect(rep.registros).toHaveLength(0)
    expect(rep.registros_solo_refresco).toHaveLength(40)
    const ids = new Set(rep.registros.map(r => r.meta.doc_id))
    for (const r of rep.registros_solo_refresco) expect(ids.has(r.meta.doc_id)).toBe(false)
  })

  it('v1.2: CUALQUIER descarte entra a la lista de refresco, no solo el de familia', () => {
    // CAMBIO DE PREMISA (4-dic-2026, aprobado). Hasta la v1.1 la lista era
    // solo para el caso medido —código UNSPSC fuera de la familia— porque
    // territorio, veto de texto y «sin código ni texto» no se habían medido.
    //
    // La premisa era la equivocada, no la medición: **los filtros deciden el
    // NACIMIENTO, no la vida.** Un documento que ya existe en la colección lo
    // está trabajando alguien, y dejar de refrescarlo porque hoy falla un
    // filtro de nacimiento lo congela con los datos del día en que entró —el
    // cierre, la fase, el estado de la fuente— sin que nadie se entere. El
    // piso de $20M ya se comportaba así desde #303; esto extiende la misma
    // regla a las demás señales.
    //
    // Lo que NO cambia, y es la mitad del punto: el descarte sigue contado
    // como descarte, y refrescar NUNCA crea. Quien no tenga documento no
    // aparece: eso lo garantiza el paso 4 de `functions-radar/src/index.ts`,
    // que solo refresca lo que encuentra en el índice de identidad.
    // 4ª y ÚLTIMA mudanza del departamento de la prueba (Antioquia →
    // Atlántico → Valle del Cauca → un nombre inventado). Cada ampliación de
    // la frontera dejaba adentro al "de afuera" de ayer y el test pasaba a
    // probar otra cosa; con A0 (27-dic-2026) la frontera llegó a los 33
    // departamentos reales, así que YA NO EXISTE un departamento de verdad
    // que pueda hacer este papel. Un lugar que no existe no lo puede activar
    // ninguna decisión de negocio ni ninguna ampliación geográfica.
    const fuera: FilaSecop = {
      ...una('minima_limpia'),
      departamento_entidad: 'Departamento del Sol',
    }
    const rep = ingerirSecop([fuera], hash)
    expect(rep.descartes.fuera_de_territorio).toBe(1)   // la cifra no se movió
    expect(rep.registros).toHaveLength(0)               // no nace
    expect(rep.registros_solo_refresco).toHaveLength(1) // pero se refresca si existe
  })

  it('las dos listas son DISJUNTAS: nada nace y se refresca a la vez', () => {
    // Es la invariante que hace que la cifra del resumen de corrida se pueda
    // leer: `refrescados` y `creados` nunca cuentan el mismo proceso.
    const rep = ingerirSecop([
      una('minima_limpia'),
      { ...una('minima_limpia'), id_del_proceso: 'CO1.REQ.VETO1', departamento_entidad: 'Departamento del Sol' },
      { ...una('minima_limpia'), id_del_proceso: 'CO1.REQ.VETO2', codigo_principal_de_categoria: 'V1.81112200' },
    ], hash)
    const nacen = new Set(rep.registros.map(r => r.meta.doc_id))
    expect(nacen.size).toBeGreaterThan(0)
    expect(rep.registros_solo_refresco).toHaveLength(2)
    for (const r of rep.registros_solo_refresco) {
      expect(nacen.has(r.meta.doc_id)).toBe(false)
    }
  })

  it('la muestra del contador territorial también está acotada', () => {
    // Mismo departamento inventado que arriba, y por la misma razón: ningún
    // departamento real queda fuera de la frontera desde A0 (ver la nota de
    // la 4ª mudanza).
    const base: FilaSecop = {
      ...una('minima_limpia'),
      departamento_entidad: 'Departamento del Sol',
    }
    const muchas: FilaSecop[] = []
    for (let i = 0; i < 25; i++) muchas.push({ ...base, id_del_proceso: `CO1.REQ.SOL${i}` })
    const rep = ingerirSecop(muchas, hash)
    expect(rep.observados.total).toBe(25)
    expect(rep.observados.habrian_calificado).toBe(25)
    expect(rep.observados.ejemplos).toHaveLength(10)
    expect(rep.procesos).toBe(0)
  })

  it('DESGLOSA la admisión por motivo, con un caso de cada uno de los SIETE', () => {
    // El docblock de `DescartesIngesta` lo exige: todo cubo nuevo va con un
    // fixture que lo ejercite. Acá no hay cubo nuevo sino la PARTICIÓN del que
    // ya había — y por eso lo que se fija es que los siete sumen exactamente
    // los procesos evaluados, para que la cifra histórica siga siendo legible.
    //
    // Cada fila es un motivo distinto, y es el punto: desde la ampliación
    // «fuera de territorio» dejó de significar una sola cosa.
    //
    // ⚠ A0 (27-dic-2026) agregó claves que SIEMPRE valen cero acá, porque son
    // motivos de procesos que ENTRAN y el contador solo cuenta descartes.
    // `bajo_el_piso_de_zona` es la que engaña: el piso es de nacimiento, así
    // que esos procesos entran al reporte y el que no los crea es la corrida.
    const UMBRAL = 511_708_497
    const filas: FilaSecop[] = [
      // resto del país, por debajo del umbral — el caso MASIVO
      { ...una('minima_limpia'), id_del_proceso: 'CO1.REQ.MET',
        departamento_entidad: 'Meta', precio_base: '80000000' },
      // resto del país, presupuesto que no se puede leer: no entra, SE CUENTA
      { ...una('minima_limpia'), id_del_proceso: 'CO1.REQ.TOL',
        departamento_entidad: 'Tolima', precio_base: '0' },
      // un nombre que no es un departamento: fuera del territorio.
      // Reemplaza al departamento que hacía este papel antes de A0: ese se
      // movió de lista tres veces en tres semanas y rompió el test cada vez
      // sin que nada estuviera mal. Un nombre inventado no se muda.
      { ...una('minima_limpia'), id_del_proceso: 'CO1.REQ.XXX',
        departamento_entidad: 'Departamento del Sol' },
    ]
    const rep = ingerirSecop(filas, hash)
    const porMotivo = rep.descartes.fuera_de_territorio_por_motivo

    // Uno de cada uno de los que DESCARTAN, y ni uno de más.
    expect(porMotivo.bajo_el_umbral).toBe(1)
    expect(porMotivo.sin_presupuesto_legible).toBe(1)
    expect(porMotivo.fuera_del_territorio).toBe(1)
    // Los motivos de los ADMITIDOS quedan en cero: un proceso que entró no es
    // un descarte. `bajo_el_piso_de_zona` también — ver el aviso de arriba.
    expect(porMotivo.zona_sobre_el_piso).toBe(0)
    expect(porMotivo.sobre_el_umbral).toBe(0)
    expect(porMotivo.valor_por_confirmar).toBe(0)
    expect(porMotivo.bajo_el_piso_de_zona).toBe(0)

    // LA INVARIANTE: la partición suma el total, ni uno de más ni de menos.
    const suma = Object.values(porMotivo).reduce((a, b) => a + b, 0)
    expect(suma).toBe(rep.descartes.fuera_de_territorio)
    expect(rep.descartes.fuera_de_territorio).toBe(3)
    expect(rep.procesos).toBe(0)

    // Y el mismo proceso del Meta, por encima del umbral, SÍ entra: lo único
    // que cambia es la plata.
    const arriba = ingerirSecop([{ ...una('minima_limpia'), id_del_proceso: 'CO1.REQ.MET2',
      departamento_entidad: 'Meta', precio_base: String(UMBRAL + 1) }], hash)
    expect(arriba.procesos).toBe(1)
    expect(arriba.descartes.fuera_de_territorio).toBe(0)
  })

  it('los MISMOS procesos, con Antioquia, ahora SÍ entran', () => {
    // El contraste que vale la pena fijar: lo único que cambió es el
    // departamento. Antes los 25 se contaban y se tiraban; ahora nacen.
    //
    // Nacen aunque estén bajo el piso de $80M de A0: el piso es de
    // NACIMIENTO y se aplica en la corrida, no en la ingesta — acá siguen
    // siendo procesos admitidos (ver `admisionPorZona`).
    const base: FilaSecop = {
      ...una('minima_limpia'),
      departamento_entidad: 'Antioquia',
    }
    const muchas: FilaSecop[] = []
    for (let i = 0; i < 25; i++) muchas.push({ ...base, id_del_proceso: `CO1.REQ.ANT${i}` })
    const rep = ingerirSecop(muchas, hash)
    expect(rep.observados.total).toBe(0)
    expect(rep.descartes.fuera_de_territorio).toBe(0)
    expect(rep.procesos).toBe(25)
  })
})

// ── El escape de telecom: código suelto y códigos secundarios ────────────────

describe('CODIGOS_ACEPTADOS_NEG — el código suelto de 8 dígitos', () => {
  // Pieza NEUTRA a propósito: el léxico de NEG no la reconoce Y el filtro por
  // objeto no la toca. Antes era «suministro de refrigerios», que dejó de ser
  // neutra cuando la familia `alimentos` entró al filtro — y entonces estas
  // pruebas del CÓDIGO empezaron a fallar por el OBJETO, que no es lo suyo.
  const OBJ_AJENO = 'SUMINISTRO DE PAPELERIA Y UTILES DE OFICINA PARA LA ENTIDAD'

  it('LA LISTA de telecom/alturas queda fijada, y TORRE sola no esta', () => {
    // Si manana cambia, que sea una decision y no un descuido. Y sobre todo:
    // que nadie agregue TORRE suelta sin ver que vuelve el ascensor.
    expect([...TERMINOS_TELECOM_ALTURAS]).toEqual([
      'TELECOMUNICACIONES', 'TELECOMUNICACION', 'ANTENA', 'ANTENAS',
      'MASTIL', 'MASTILES',
      'AUTOSOPORTADA', 'AUTOSOPORTADAS', 'AUTOSOPORTADO', 'AUTOSOPORTADOS',
      'RIENDADA', 'RIENDADAS', 'ARRIOSTRADA', 'ARRIOSTRADAS',
      'TORRE TELECOMUNICACIONES', 'TORRES TELECOMUNICACIONES',
      'TORRE COMUNICACIONES', 'TORRES COMUNICACIONES',
      'ESTACION BASE', 'ESTACIONES BASE',
      'LUCES OBSTRUCCION', 'BALIZAJE',
      'PARARRAYOS', 'PUESTA TIERRA',
      'LINEA VIDA', 'LINEAS VIDA',
      'SIPRA',
    ])
    expect(TERMINOS_TELECOM_ALTURAS).not.toContain('TORRE')
    expect(TERMINOS_TELECOM_ALTURAS).not.toContain('TORRES')
    // SPT NO está, y no es descuido: 3 letras contra un mínimo de 4, así que
    // el tokenizador la descarta antes de armar bigramas; al caerse recompone
    // la adyacencia («SISTEMAS SPT Y SIPRA» -> `SISTEMAS SIPRA`); y además
    // choca con el ensayo geotecnico Standard Penetration Test.
    expect(TERMINOS_TELECOM_ALTURAS).not.toContain('SPT')
    expect(coincideTelecomAlturas('MANTENIMIENTO DEL SPT DEL EDIFICIO').coincide).toBe(false)
    // SIPRA sí, y por eso el caso que la motivó queda cubierto.
    expect(coincideTelecomAlturas('ADQUIRIR Y MANTENER LOS SISTEMAS SPT Y SIPRA DE LAS ESTACIONES').coincide)
      .toBe(true)
    // Las que se dejaron FUERA a proposito, por discutibles.
    expect(coincideTelecomAlturas('MANTENIMIENTO DE LA TORRE DE CONTROL DEL AEROPUERTO').coincide)
      .toBe(false)
    expect(coincideTelecomAlturas('MANTENIMIENTO PARA LA TORRE DE ALTURAS DEL CENTRO').coincide)
      .toBe(false)
  })

  it('el limite con la obra de aeropuertos corta por TIPO DE TRABAJO', () => {
    // Misma entidad, dos trabajos distintos: lo que decide es qué se construye.
    const siEsNeg = [
      'MANTENIMIENTO DE TORRES DE TELECOMUNICACIONES DEL AEROPUERTO',
      'SUMINISTRO E INSTALACION DE ESTACION BASE DE TELECOMUNICACIONES',
      'MANTENIMIENTO DE LAS ESTACIONES BASE DE LA RED',
      'SUMINISTRO DE LUCES DE OBSTRUCCION PARA LA PISTA',
      'MANTENIMIENTO DEL SISTEMA DE BALIZAJE DEL AERODROMO',
      'INSTALACION DE LINEAS DE VIDA VERTICALES EN LA ESTRUCTURA',
    ]
    for (const obj of siEsNeg) expect(coincideTelecomAlturas(obj).coincide, obj.slice(0, 45)).toBe(true)

    const noEsNeg = [
      'MANTENIMIENTO DE LA TERMINAL Y LA TORRE DE CONTROL DEL AEROPUERTO DE PLATO',
      'ADQUIRIR UN ASCENSOR PARA LA TORRE DE CONTROL DE QUIBDO',
    ]
    for (const obj of noEsNeg) expect(coincideTelecomAlturas(obj).coincide, obj.slice(0, 45)).toBe(false)
  })

  it('«PUESTA TIERRA» es la forma que el tokenizador puede ver', () => {
    // «PUESTA A TIERRA» pierde la «A» por corta. Escribirlo con la A seria un
    // termino que nunca coincide; asi cubre las dos formas de la fuente.
    expect(TERMINOS_TELECOM_ALTURAS).not.toContain('PUESTA A TIERRA')
    for (const obj of [
      'INSTALACION DEL SISTEMA DE PUESTA A TIERRA Y PARARRAYOS DE LA TORRE',
      'MANTENIMIENTO DE PUESTA A TIERRA DE LA ESTACION',
    ]) {
      expect(coincideTelecomAlturas(obj).terminos, obj.slice(0, 40)).toContain('PUESTA TIERRA')
    }
    expect(coincideTelecomAlturas('SUMINISTRO E INSTALACION DE PARARRAYOS').coincide).toBe(true)
  })

  it('«LINEAS VIDA» cubre las verticales sin termino propio', () => {
    expect(coincideTelecomAlturas('INSTALACION DE LINEAS DE VIDA VERTICALES').terminos)
      .toEqual(['LINEAS VIDA'])
    expect(TERMINOS_TELECOM_ALTURAS).not.toContain('VERTICAL')
    expect(TERMINOS_TELECOM_ALTURAS).not.toContain('VERTICALES')
  })

  it('EL HUECO CONOCIDO: «luz de obstruccion» en singular no se puede expresar', () => {
    // El tokenizador descarta palabras de menos de 4 letras, y LUZ tiene tres:
    // el bigrama no se puede formar. Ponerlo en la lista seria un termino que
    // miente. Esta prueba fija el hueco para que se vea, no para taparlo.
    expect(terminosDelObjeto('SUMINISTRO DE LUZ DE OBSTRUCCION')).not.toContain('LUZ OBSTRUCCION')
    expect(coincideTelecomAlturas('SUMINISTRO DE LUZ DE OBSTRUCCION').coincide).toBe(false)
    // El plural si, y BALIZAJE cubre casi lo mismo.
    expect(coincideTelecomAlturas('SUMINISTRO DE LUCES DE OBSTRUCCION').coincide).toBe(true)
    // Y OBSTRUCCION sola no entra: en obra publica es alcantarillado tapado.
    expect(coincideTelecomAlturas('DESTAPONAMIENTO POR OBSTRUCCION DEL ALCANTARILLADO').coincide)
      .toBe(false)
  })

  it('la lista es exactamente un codigo, y es ese', () => {
    // Si manana son dos, que sea una decision y no un descuido.
    expect([...CODIGOS_ACEPTADOS_NEG]).toEqual(['43222903'])
  })

  it('43222903 de principal entra como SI, con origen propio', () => {
    const c = clasificarProceso('V1.43222903', OBJ_AJENO, TERMINOS_NEG)
    expect(c.veredicto).toBe('si')
    expect(c.origen_codigo).toBe('codigo')
    expect(c.familia).toBe('familia_neg')
  })

  it('EL CONTROL DE PRECISION: 43222900 NO es 43222903', () => {
    // La clase 432229 entera es ruido; lo aceptado es un codigo suyo. Si la
    // comparacion fuera por prefijo de clase, este entraria tambien — y de
    // hecho viene de secundario en el proceso real que abrio todo esto.
    expect(origenCodigoNeg('V1.43222900')).toBe(null)
    expect(clasificarProceso('V1.43222900', OBJ_AJENO, TERMINOS_NEG).veredicto).toBe('no')
  })

  it('la familia 43 y la clase 4322 siguen CERRADAS', () => {
    for (const cod of ['V1.43221700', 'V1.43222600', 'V1.43230000', 'V1.43211500']) {
      expect(origenCodigoNeg(cod), cod).toBe(null)
      expect(clasificarProceso(cod, OBJ_AJENO, TERMINOS_NEG).veredicto, cod).toBe('no')
    }
  })

  it('lee las DOS formas con que la fuente escribe el prefijo', () => {
    // `V1.43222903` en codigo_principal_de_categoria y `V143222903` dentro de
    // categorias_adicionales. Comparar el literal dejaria entrar una y no otra.
    expect(digitosCategoria('V1.43222903')).toBe('43222903')
    expect(digitosCategoria('V143222903')).toBe('43222903')
    expect(digitosCategoria('43222903')).toBe('43222903')
    expect(origenCodigoNeg('V143222903')).toBe('codigo')
  })
})

describe('codigo_en_secundarios — el cajon de menor confianza', () => {
  // Pieza NEUTRA a propósito: el léxico de NEG no la reconoce Y el filtro por
  // objeto no la toca. Antes era «suministro de refrigerios», que dejó de ser
  // neutra cuando la familia `alimentos` entró al filtro — y entonces estas
  // pruebas del CÓDIGO empezaron a fallar por el OBJETO, que no es lo suyo.
  const OBJ_AJENO = 'SUMINISTRO DE PAPELERIA Y UTILES DE OFICINA PARA LA ENTIDAD'
  const OBJ_NEG = 'MANTENIMIENTO Y ADECUACION DE LA INFRAESTRUCTURA FISICA DE LA SEDE'
  const sec = (s: readonly string[]) => ({ secundarios: s })

  it('principal fuera + secundario en familia + TEXTO -> PROBABLE, no SI', () => {
    const c = clasificarProceso('V1.72141100', OBJ_NEG, TERMINOS_NEG, sec(['72103300']))
    expect(c.veredicto).toBe('probable')
    expect(c.senal).toBe('codigo_en_secundarios')
    expect(sePersiste(c.veredicto)).toBe(true)
  })

  // ── EL CASO QUE MOTIVÓ A `SIPRA` ───────────────────────────────────────────
  //
  // Un contrato en tres fases cuyo objeto nombra «los sistemas SPT y SIPRA».
  // Dos de sus fases YA traían el secundario aceptado 72103300: lo que les
  // faltaba no era el código, era el TÉRMINO. Con `SIPRA` en el léxico entran
  // por el camino de siempre —secundario aceptado + texto— sin ninguna puerta
  // nueva ni excepción escrita para ellas. Si alguien quita `SIPRA`, esto cae.
  it('SIPRA: fase con secundario aceptado entra por el camino NORMAL', () => {
    const OBJ = 'MANTENIMIENTO PREVENTIVO Y CORRECTIVO DE LOS SISTEMAS SPT Y SIPRA'
    const c = clasificarProceso('V1.72141100', OBJ, TERMINOS_NEG, sec(['72103300']))
    expect(c.veredicto).toBe('probable')
    expect(c.senal).toBe('codigo_en_secundarios')
    expect(sePersiste(c.veredicto)).toBe(true)
    // Entra por el léxico de telecom/alturas, no por el amplio: el objeto no
    // trae ninguno de los 43 términos de edificaciones.
    expect(coincideTelecomAlturas(OBJ).coincide).toBe(true)
    expect(coincideVocabulario(OBJ, TERMINOS_NEG).coincide).toBe(false)
  })

  it('pero SIN el secundario aceptado, SIPRA sola no alcanza', () => {
    // El léxico NO es una puerta de entrada por sí mismo: sigue haciendo falta
    // que la entidad haya declarado el código. Las fases de ese mismo contrato
    // que no lo traen se quedan fuera, y eso es correcto.
    const c = clasificarProceso(
      'V1.72141100', 'MANTENIMIENTO DE LOS SISTEMAS SPT Y SIPRA', TERMINOS_NEG, sec([]))
    expect(c.veredicto).toBe('no')
  })

  it('EL SEGUNDO IDIOMA: secundario + texto de TELECOM tambien entra', () => {
    // El lexico de NEG es de edificaciones; esto no trae ni uno de sus 43
    // terminos y aun asi es el oficio de NEG.
    const c = clasificarProceso('V1.72141100',
      'MANTENIMIENTO DE TORRES DE TELECOMUNICACIONES DE LA RED DE MONITOREO',
      TERMINOS_NEG, sec(['72103300']))
    expect(c.terminos, 'ni un termino del lexico de NEG').toEqual([])
    expect(c.veredicto).toBe('probable')
    expect(c.senal).toBe('codigo_en_secundarios')
  })

  it('TORRE sola NO alcanza: el ascensor de la «Torre B» no entra', () => {
    // El falso positivo que obligo a no poner TORRE suelta en el lexico. Una
    // torre es un edificio tan a menudo como una estructura.
    const c = clasificarProceso('V1.24101600',
      'ADQUISICION E INSTALACION DE LOS ASCENSORES DE LA TORRE B Y DE UNA PLATAFORMA',
      TERMINOS_NEG, sec(['72101500', '81101500']))
    expect(c.veredicto).toBe('no')
    // La SEÑAL cambio el 27-dic-2026 y la causa nueva es mas honesta: antes
    // salia por el codigo UNSPSC (el objeto pasaba limpio porque veia
    // `INSTALACION` como ancla); ahora sale por lo que de verdad dice la
    // frase —son ascensores de un ala de edificio—. El veredicto es el mismo.
    expect(c.senal).toBe('objeto_fuera_de_alcance')
  })

  it('las palabras de estructura valen SUELTAS, como vienen en la fuente', () => {
    // «MASTILES Y/O ANTENAS (AUTOSOPORTADAS, RIENDADAS...)» no dice «torre».
    for (const obj of [
      'REALIZAR MANTENIMIENTO PREVENTIVO Y CORRECTIVO DE MASTILES Y/O ANTENAS AUTOSOPORTADAS RIENDADAS',
      'IMPLEMENTACION DE TORRE AUTOSOPORTADA 35 MTS EN CENTRO DE CONTROL',
      'INSTALACION Y CERTIFICACION DEL SISTEMA DE LINEAS DE VIDA',
    ]) {
      const c = clasificarProceso('V1.72141100', obj, TERMINOS_NEG, sec(['72103300']))
      expect(c.veredicto, obj.slice(0, 40)).toBe('probable')
      expect(c.senal, obj.slice(0, 40)).toBe('codigo_en_secundarios')
    }
  })

  it('el segundo idioma NO abre ninguna puerta por si solo', () => {
    // Sin codigo secundario aceptado, hablar de antenas no basta: el texto de
    // telecom solo se consulta en la via del secundario.
    const c = clasificarProceso('V1.43221700',
      'MANTENIMIENTO DE ANTENAS DE TELECOMUNICACIONES', TERMINOS_NEG, sec(['43211500']))
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('codigo_fuera_de_familia')
  })

  it('EL FRENO: secundario aceptado pero NINGUN idioma habla -> NO, y se cuenta', () => {
    // Se exigen las dos cosas. Con el secundario solo, el cajón media 2.052
    // procesos/ano y tres cuartas partes no traian una palabra del lexico.
    const c = clasificarProceso('V1.72141100', OBJ_AJENO, TERMINOS_NEG, sec(['72103300']))
    expect(c.veredicto).toBe('no')
    expect(sePersiste(c.veredicto)).toBe(false)
    // Cae por su codigo principal y queda contado ahi: no se descarta callado.
    expect(c.senal).toBe('codigo_fuera_de_familia')
  })

  it('LA OBRA GIGANTE: ingenieria civil de secundario sin lexico NO entra', () => {
    // El caso que mas pesaba en la medicion: obras mayores donde la entidad
    // lista 811015 entre las categorias del contrato. Decenas de miles de
    // millones, muy por encima de lo que NEG puede tomar.
    const ptar: FilaSecop = {
      ...una('minima_limpia'),
      id_del_proceso: 'CO1.REQ.PTAR1',
      codigo_principal_de_categoria: 'V1.72121500',
      categorias_adicionales: 'V1.72152700,V1.81101500',
      precio_base: '164393302737',
      descripci_n_del_procedimiento:
        'CONSTRUCCION Y PUESTA EN MARCHA DE LA PLANTA DE TRATAMIENTO DE AGUAS RESIDUALES PTAR FASE I',
    } as FilaSecop
    const rep = ingerirSecop([ptar], hash)
    expect(rep.registros.find(x => x.doc.id_secop === 'CO1.REQ.PTAR1')).toBeUndefined()
    expect(rep.por_senal.codigo_en_secundarios).toBe(0)
  })

  it('un secundario NUNCA produce SI, ni con el texto de acuerdo', () => {
    // Es la linea que separa «el proceso INCLUYE esto» de «el proceso ES esto».
    const c = clasificarProceso('V1.72141100', OBJ_NEG, TERMINOS_NEG, sec(['72103300']))
    expect(c.veredicto).toBe('probable')
    expect(c.veredicto).not.toBe('si')
    expect(c.senal).toBe('codigo_en_secundarios')
  })

  it('la Pieza 1 NO depende del lexico: 43222903 de principal sigue en SI', () => {
    // El codigo suelto es una aceptacion por codigo, no por texto. Exigirle
    // lexico seria cambiarle la naturaleza.
    const c = clasificarProceso('V1.43222903', OBJ_AJENO, TERMINOS_NEG)
    expect(c.veredicto).toBe('si')
    expect(c.origen_codigo).toBe('codigo')
  })

  it('el principal MANDA: si ya es de NEG, el secundario no lo baja', () => {
    const c = clasificarProceso('V1.72101500', OBJ_AJENO, TERMINOS_NEG, sec(['43221700']))
    expect(c.veredicto).toBe('si')
    expect(c.senal).toBe('codigo_en_familia')
  })

  it('tambien rescata cuando NO hay principal todavia', () => {
    // Lo recien publicado llega sin codigo principal; si la entidad ya declaro
    // uno nuestro de secundario y el texto acompana, no hay razon para esperar.
    const c = clasificarProceso(null, OBJ_NEG, TERMINOS_NEG, sec(['83101800']))
    expect(c.veredicto).toBe('probable')
    expect(c.senal).toBe('codigo_en_secundarios')
  })

  it('sin principal, con secundario y SIN texto, tampoco entra', () => {
    const c = clasificarProceso(null, OBJ_AJENO, TERMINOS_NEG, sec(['83101800']))
    expect(c.veredicto).toBe('no')
    expect(sePersiste(c.veredicto)).toBe(false)
  })

  it('el codigo suelto tambien vale de secundario', () => {
    const c = clasificarProceso('V1.43221700', OBJ_NEG, TERMINOS_NEG, sec(['43222903']))
    expect(c.veredicto).toBe('probable')
    expect(c.senal).toBe('codigo_en_secundarios')
  })

  it('EL CONTROL NEGATIVO: IT puro de la familia 43 sigue en NO', () => {
    // Sin secundario aceptado y sin lexico. Es el caso que la bandeja NO debe
    // ver: si este entrara, la ampliacion habria inundado en vez de rescatar.
    const c = clasificarProceso('V1.43221700',
      'ADQUISICION DE EQUIPOS DE COMPUTO Y LICENCIAS DE SOFTWARE PARA LA ENTIDAD',
      TERMINOS_NEG, sec(['43211500', '43222600', '81112200']))
    expect(c.veredicto).toBe('no')
    // La señal cambió de `codigo_fuera_de_familia` a ésta cuando entró el
    // filtro por objeto, que se evalúa ANTES: hoy sale porque el objeto es de
    // cómputo, no porque el código no sea de NEG. Lo que este test vigila —que
    // NO entre— se cumple igual, y por un motivo más preciso: si algún día la
    // familia 43 se abriera por código, este proceso tendría que seguir fuera.
    expect(c.senal).toBe('objeto_fuera_de_alcance')
    // Sale como compra: es la primera familia que el objeto nombra.
    expect(c.familia_objeto).toBe('compras')
    expect(sePersiste(c.veredicto)).toBe(false)
  })

  it('sin secundarios, nada cambia respecto a antes', () => {
    const conLista = clasificarProceso('V1.72141100', OBJ_NEG, TERMINOS_NEG, sec([]))
    const sinLista = clasificarProceso('V1.72141100', OBJ_NEG, TERMINOS_NEG)
    expect(conLista.senal).toBe('obra_con_codigo_ajeno')
    expect(sinLista.senal).toBe('obra_con_codigo_ajeno')
    expect(conLista.veredicto).toBe(sinLista.veredicto)
  })

  it('el territorio se sigue aplicando DESPUES, y deja huella', () => {
    const c = clasificarProceso('V1.72141100', OBJ_NEG, TERMINOS_NEG,
      { departamento: 'Departamento del Sol', secundarios: ['72103300'] })
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('fuera_de_territorio')
    expect(c.senal_previa).toBe('codigo_en_secundarios')
    expect(c.habria_calificado).toBe(true)
  })
})

describe('el lector de categorias_adicionales, contra la forma real de la fuente', () => {
  it('parte por coma y acepta las dos formas del prefijo', () => {
    const f = {
      ...una('minima_limpia'),
      categorias_adicionales: 'V1.43221700,V1.43222600,V1.43222900,V1.72103300,V1.72141100',
    } as FilaSecop
    expect(categoriasSecundarias(f))
      .toEqual(['43221700', '43222600', '43222900', '72103300', '72141100'])
  })

  it('lo que no tiene forma de categoria se descarta, sin romper', () => {
    const f = { ...una('minima_limpia'), categorias_adicionales: 'V1.7210, , basura, 123' } as FilaSecop
    expect(categoriasSecundarias(f)).toEqual([])
    const vacio = { ...una('minima_limpia') } as FilaSecop
    expect(categoriasSecundarias(vacio)).toEqual([])
  })
})

describe('el caso real que abrio esto: IDIGER, de punta a punta', () => {
  // Fila REAL del dataset (CO1.REQ.11452254, fase del 30-nov-2026). Principal
  // 72141100 —fuera de las familias—, y 72103300 de secundario. Hoy el radar lo
  // descarta; este es el proceso que no debia escaparse.
  const idiger: FilaSecop = {
    ...una('minima_limpia'),
    id_del_proceso: 'CO1.REQ.11452254',
    referencia_del_proceso: 'FONDIGER-SA-MC-003-2026  (Manifestación de interés (Menor Cuantía))',
    entidad: 'INSTITUTO DISTRITAL DE GESTIÓN DE RIESGOS Y CAMBIO CLIMÁTICO - IDIGER',
    departamento_entidad: 'Distrito Capital de Bogotá',
    fase: 'Manifestación de interés (Menor Cuantía)',
    codigo_principal_de_categoria: 'V1.72141100',
    categorias_adicionales: 'V1.43221700,V1.43222600,V1.43222900,V1.72103300,V1.72141100',
    precio_base: '472816570',
    modalidad_de_contratacion: 'Selección Abreviada de Menor Cuantía',
    descripci_n_del_procedimiento:
      'ADQUISICIÓN, MONTAJE Y MANTENIMIENTO A TORRES DE TELECOMUNICACIONES DE LAS REDES '
      + 'DE MONITOREO, INCLUYENDO INSTALACIÓN DE SUS LÍNEAS DE VIDA Y MEMORIAS DE CÁLCULO',
  } as FilaSecop

  it('ENTRA por el segundo idioma, no por el léxico de NEG', () => {
    // El caso entra, pero NO por donde uno creería: su objeto no trae NI UNO
    // de los 43 términos del léxico de NEG, que es un vocabulario de
    // mantenimiento de EDIFICACIONES. `MANTENIMIENTO` suelto no es término —lo
    // son compuestos como `MANTENIMIENTO INFRAESTRUCTURA`— e `INFRAESTRUCTURA`
    // no aparece en el objeto. Lo que habla es TELECOMUNICACIONES.
    //
    // Se afirman las dos cosas a la vez a propósito: si alguien agregara
    // «MANTENIMIENTO» al léxico de NEG, la primera afirmación caería y habría
    // que mirar de nuevo por qué este caso entra.
    const c = clasificarProceso('V1.72141100', idiger.descripci_n_del_procedimiento as string,
      TERMINOS_NEG, { secundarios: ['43221700', '43222600', '43222900', '72103300'] })
    expect(c.terminos, 'ni un término del léxico de NEG').toEqual([])
    expect(coincideTelecomAlturas(idiger.descripci_n_del_procedimiento as string).terminos)
      .toContain('TELECOMUNICACIONES')
    expect(origenEnSecundarios(['43221700', '43222600', '43222900', '72103300']))
      .toEqual({ codigo: '72103300', origen: 'familia' })

    const rep = ingerirSecop([idiger], hash)
    const r = rep.registros.find(x => x.doc.id_secop === 'CO1.REQ.11452254')
    expect(r, 'IDIGER tiene que crear documento').toBeDefined()
    expect(r!.meta.clasificacion.veredicto).toBe('probable')
    expect(r!.meta.clasificacion.senal).toBe('codigo_en_secundarios')
    expect(rep.por_senal.codigo_en_secundarios).toBe(1)
  })

  it('su 43222900 NO es lo que lo reconoce: es el 72103300', () => {
    // Si alguien «arreglara» la comparacion a prefijo de clase, nadie se
    // enteraria. Se prueba quitando el 72103300 y dejando el resto: el
    // reconocimiento por secundario tiene que apagarse.
    expect(origenEnSecundarios(['43221700', '43222600', '43222900', '72141100'])).toBe(null)
    expect(origenCodigoNeg('V1.43222900')).toBe(null)
  })
})

/**
 * LA PUERTA DE SALIDA: clases que NEG dejó fuera de su alcance.
 *
 * Lo que fija este bloque, y por qué cada cosa:
 *  · la exclusión gana sobre la familia del RUP — es el único punto donde el
 *    código principal pierde, y si el orden se invirtiera dejaría de existir;
 *  · el MOTIVO es exacto y distinto por clase (un motivo genérico sobre un
 *    código que SÍ está en familia sería una explicación falsa en la auditoría);
 *  · el texto no la levanta, pero el costo queda contado;
 *  · la fuga del secundario, que es por donde se escapaba en el intento previo;
 *  · y el CONTROL: el AC y el equipo pesado NO están excluidos todavía. Si
 *    alguien los agrega sin la lista blanca que Giovanny exigió, este archivo
 *    se cae y dice por qué.
 */
describe('clases fuera del alcance de NEG — la puerta de salida', () => {
  const OBJ_NEG = 'MANTENIMIENTO Y ADECUACION DE LA INFRAESTRUCTURA FISICA DE LA SEDE'
  // Pieza NEUTRA a propósito: el léxico de NEG no la reconoce Y el filtro por
  // objeto no la toca. Antes era «suministro de refrigerios», que dejó de ser
  // neutra cuando la familia `alimentos` entró al filtro — y entonces estas
  // pruebas del CÓDIGO empezaron a fallar por el OBJETO, que no es lo suyo.
  const OBJ_AJENO = 'SUMINISTRO DE PAPELERIA Y UTILES DE OFICINA PARA LA ENTIDAD'

  it('LA EXCLUSION GANA SOBRE LA FAMILIA: 721510 esta dentro de V1.7215 y aun asi sale no', () => {
    // Sin la puerta de salida este mismo código daría `si` / `codigo_en_familia`:
    // la familia del RUP lo reconoce. Eso es justo lo que se está anulando.
    expect(familiaRup('V1.72151000')).toBe('familia_neg')

    const c = clasificarProceso('V1.72151000', OBJ_AJENO, TERMINOS_NEG)
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('codigo_en_clase_excluida')
    expect(sePersiste(c.veredicto)).toBe(false)
    // La familia se sigue reportando con la verdad: el código ERA de familia.
    // Borrarla para "explicar" el descarte sería falsear el dato de entrada.
    expect(c.familia).toBe('familia_neg')
  })

  it('EL MOTIVO ES EXACTO Y DISTINTO POR CLASE, no uno generico', () => {
    const caldera = clasificarProceso('V1.72151000', OBJ_AJENO, TERMINOS_NEG)
    const instrum = clasificarProceso('V1.72154200', OBJ_AJENO, TERMINOS_NEG)

    expect(caldera.motivo_exclusion).toBe('clase fuera del alcance de NEG: calderas y hornos')
    expect(instrum.motivo_exclusion).toBe('clase fuera del alcance de NEG: instrumentación')
    expect(caldera.motivo_exclusion).not.toBe(instrum.motivo_exclusion)

    // Y NUNCA el motivo que imprimía el intento anterior, que era falso para
    // estos procesos: el código no está fuera de las familias del radar.
    for (const c of [caldera, instrum]) {
      expect(c.motivo_exclusion).not.toMatch(/fuera de las familias/i)
    }
  })

  it('EL TEXTO NO LA LEVANTA, pero el costo de la decision queda contado', () => {
    // El objeto habla el idioma de NEG y la clase igual sale. Si el texto
    // pudiera levantarla, la exclusión no serviría en los casos que la motivaron.
    const c = clasificarProceso('V1.72151000', OBJ_NEG, TERMINOS_NEG)
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('codigo_en_clase_excluida')
    expect(c.terminos.length).toBeGreaterThan(0)
    // Éste es el número que mide si la lista se pasó de ancha.
    expect(c.descartado_con_texto_coincidente).toBe(true)
  })

  it('INSENSIBLE AL PUNTO: las dos formas de la fuente dan el mismo veredicto', () => {
    // `codigo_principal_de_categoria` trae `V1.72151000` y `categorias_adicionales`
    // trae `V172151000`. Comparar el literal excluiría por una columna y no por
    // la otra — la fuga exacta del intento anterior.
    const conPunto = clasificarProceso('V1.72151000', OBJ_AJENO, TERMINOS_NEG)
    const sinPunto = clasificarProceso('V172151000', OBJ_AJENO, TERMINOS_NEG)
    const pelado = clasificarProceso('72151000', OBJ_AJENO, TERMINOS_NEG)

    for (const c of [conPunto, sinPunto, pelado]) {
      expect(c.senal).toBe('codigo_en_clase_excluida')
      expect(c.motivo_exclusion).toBe('clase fuera del alcance de NEG: calderas y hornos')
    }
  })

  it('LA FUGA DEL SECUNDARIO: una clase excluida no rescata por la puerta de atras', () => {
    // Principal fuera de familia + texto que coincide + secundario de la clase
    // excluida. Antes entraba como `probable` porque el secundario no pasaba por
    // la lista; ahora ese secundario no vale como rescate. El objeto no es obra
    // sobre una edificación, que se quedaría a la vista por su cuenta.
    const c = clasificarProceso('V1.90101600',
      'MANTENIMIENTO DE EQUIPOS E INFRAESTRUCTURA FISICA DE LA SEDE', TERMINOS_NEG, {
      secundarios: ['72151000'],
    })
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('codigo_fuera_de_familia')
    // Cae por su código principal y queda contado ahí: no se pierde en silencio.
    expect(c.descartado_con_texto_coincidente).toBe(true)

    // Y el helper lo dice por su cuenta, no solo el clasificador.
    expect(origenEnSecundarios(['72151000'])).toBe(null)
  })

  it('pero un secundario LEGITIMO junto a uno excluido SI rescata', () => {
    // Un contrato puede listar calderas de paso y además traer trabajo nuestro.
    // Saltar el secundario excluido y seguir mirando es distinto de descartar el
    // proceso entero, y esto fija la diferencia.
    const c = clasificarProceso('V1.90101600', OBJ_NEG, TERMINOS_NEG, {
      secundarios: ['72151000', '72103300'],
    })
    expect(c.veredicto).toBe('probable')
    expect(c.senal).toBe('codigo_en_secundarios')
    expect(origenEnSecundarios(['72151000', '72103300'])?.codigo).toBe('72103300')
  })

  it('CONTROL: una clase vecina de la misma familia sigue entrando', () => {
    // 721511 (plomería) vive en V1.7215 igual que calderas. La exclusión es por
    // CLASE y no se derrama a la familia.
    const c = clasificarProceso('V1.72151100', OBJ_NEG, TERMINOS_NEG)
    expect(c.veredicto).toBe('si')
    expect(c.senal).toBe('codigo_en_familia')
    expect(c.motivo_exclusion).toBe(null)
  })

  it('el motivo es null en todos los demas veredictos', () => {
    const casos = [
      clasificarProceso('V1.72151100', OBJ_NEG, TERMINOS_NEG),   // si
      clasificarProceso('V1.90101600', OBJ_AJENO, TERMINOS_NEG), // no, fuera de familia
      clasificarProceso(null, OBJ_NEG, TERMINOS_NEG),            // probable por texto
      clasificarProceso(null, OBJ_AJENO, TERMINOS_NEG),          // ni codigo ni texto
    ]
    for (const c of casos) expect(c.motivo_exclusion).toBe(null)
  })

  it('EL CONTROL QUE IMPORTA: el AC y el equipo pesado NO estan excluidos todavia', () => {
    // 721512 (aire acondicionado) sale del radar solo CON LISTA BLANCA —
    // excluirlo en seco se lleva 35 mixtos AC+UPS/planta/datacenter y 3 trabajos
    // AC reales. 721545 (equipo pesado) no lo nombró la instrucción del 26-dic.
    // Ninguno de los dos entra acá sin esa decisión tomada.
    expect(claseFueraDeAlcance('72151200')).toBe(null)
    expect(claseFueraDeAlcance('72154500')).toBe(null)

    const ac = clasificarProceso('V1.72151200', OBJ_NEG, TERMINOS_NEG)
    expect(ac.senal).not.toBe('codigo_en_clase_excluida')
    expect(ac.veredicto).toBe('si')
  })

  it('la lista y el helper no se pueden desincronizar', () => {
    // El helper se recorre desde la lista, así que agregar una clase alcanza.
    for (const [clase, motivo] of Object.entries(CLASES_FUERA_DE_ALCANCE_NEG)) {
      expect(claseFueraDeAlcance(clase + '00')).toBe(motivo)
      // Y el motivo nombra la cosa, no solo el número.
      expect(motivo).toMatch(/^clase fuera del alcance de NEG: .+/)
    }
    expect(claseFueraDeAlcance('')).toBe(null)
  })
})

describe('el filtro por objeto dentro del clasificador — la inversión de orden', () => {
  // ─────────────────────────────────────────────────────────────────────────
  // ESTO INVIERTE, A PROPÓSITO, EL ORDEN QUE EL MÓDULO DECLARA
  //
  // El docblock de `clasificarProceso` dice: «El código UNSPSC MANDA cuando
  // existe […] El orden no es negociable: si el texto pudiera sobreponerse al
  // código, un "mantenimiento de software" entraría por la palabra
  // MANTENIMIENTO». Ese miedo era que el TEXTO METIERA cosas. Lo que entra
  // aquí es lo contrario: el texto solo puede SACAR.
  //
  // La asimetría es la justificación entera, y por eso se fija con pruebas en
  // las dos direcciones: un objeto ajeno saca a un proceso aunque su código
  // sea de la familia del RUP, y NINGÚN objeto mete a un proceso cuyo código
  // no es de NEG. Si alguien algún día hace que el objeto meta procesos, la
  // segunda prueba cae.
  //
  // Sin esta inversión la instrucción no se puede cumplir: su ejemplo central
  // —«mantenimiento de ascensores» fuera, «adecuación del edificio, incluye
  // ascensor» dentro— habla de procesos que entran POR CÓDIGO de ingeniería
  // civil. Evaluar el objeto después de la familia los dejaría a los dos
  // adentro.
  // ─────────────────────────────────────────────────────────────────────────

  it('el objeto ajeno SACA aunque el código sea de la familia del RUP', () => {
    const c = clasificarProceso(
      'V1.72101500', 'MANTENIMIENTO PREVENTIVO DE ASCENSORES', TERMINOS_NEG)
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('objeto_fuera_de_alcance')
    expect(c.familia_objeto).toBe('ascensores')
  })

  it('el costo de la decisión queda medido: descarte que el léxico SÍ reconocía', () => {
    // `MANTENIMIENTO Y ADECUACION` produce el bigrama MANTENIMIENTO ADECUACION,
    // que es término FUERTE del léxico. O sea: el texto hablaba el idioma de
    // NEG y el objeto lo expulsó igual. Ése es exactamente el número que el
    // área comercial tiene que poder mirar antes de dar la lista por buena.
    const c = clasificarProceso(
      'V1.72101500', 'MANTENIMIENTO Y ADECUACION DE ASCENSORES', TERMINOS_NEG)
    expect(c.senal).toBe('objeto_fuera_de_alcance')
    expect(c.descartado_con_texto_coincidente).toBe(true)
    expect(c.terminos.length).toBeGreaterThan(0)
  })

  it('el mismo código con la familia ajena DE PASO entra, y se deja constancia', () => {
    const c = clasificarProceso(
      'V1.72101500',
      'ADECUACION LOCATIVA DEL EDIFICIO SEDE, INCLUYE MANTENIMIENTO DEL ASCENSOR',
      TERMINOS_NEG)
    expect(c.veredicto).toBe('si')
    expect(c.senal).toBe('codigo_en_familia')
    expect(c.familia_objeto).toBe('ascensores')
  })

  it('con un código ajeno, el objeto nunca da un «sí»: a lo sumo se queda a la vista', () => {
    // La obra sobre una edificación no se bota por el código, pero tampoco se
    // da por buena: entra para que alguien la lea.
    const obra = clasificarProceso(
      'V1.43211500', 'MANTENIMIENTO DE LA CUBIERTA DEL EDIFICIO SEDE', TERMINOS_NEG)
    expect(obra.veredicto).toBe('probable')
    expect(obra.senal).toBe('obra_con_codigo_ajeno')
    // Y lo que no es obra sobre una edificación sigue fuera por código.
    const equipos = clasificarProceso(
      'V1.43211500', 'MANTENIMIENTO DE EQUIPOS DE LA SEDE', TERMINOS_NEG)
    expect(equipos.veredicto).toBe('no')
    expect(equipos.senal).toBe('codigo_fuera_de_familia')
  })

  it('el objeto ilegible nace en «por verificar», no como un «sí»', () => {
    const c = clasificarProceso('V1.72101500', 'LICITACION PUBLICA', TERMINOS_NEG)
    expect(c.veredicto).toBe('probable')
    expect(c.senal).toBe('objeto_por_verificar')
    expect(c.familia_objeto).toBeNull()
  })

  it('la duda sobre el objeto no mete un código ajeno sin una palabra nuestra', () => {
    const c = clasificarProceso('V1.43211500', 'LICITACION PUBLICA', TERMINOS_NEG)
    expect(c.veredicto).toBe('no')
    expect(c.senal).toBe('codigo_fuera_de_familia')
  })

  const DUDOSOS = [
    'MEJORAMIENTO DE VIVIENDAS EN EL MUNICIPIO DE CORRALES',
    'OBRAS DE MEJORAMIENTO DE VIVIENDA CON SANEAMIENTO BASICO PARA FAMILIAS VULNERABLES',
    'REALIZAR EL MANTENIMIENTO DE CANALES PARA EL MANEJO DE AGUAS LLUVIAS',
    'SUMINISTRO DE REPUESTOS Y PRESTACION DEL SERVICIO DE MANTENIMIENTO PREVENTIVO Y CORRECTIVO DE LOS EQUIPOS',
  ]
  it.each(DUDOSOS)('lo dudoso nace para que alguien lo lea: %s', objeto => {
    const c = clasificarProceso('V1.72101500', objeto, TERMINOS_NEG)
    expect(c.veredicto).toBe('probable')
    expect(c.senal).toBe('objeto_por_verificar')
  })

  it('las viviendas fiscales, en una lista de instalaciones, no son vivienda', () => {
    const c = clasificarProceso('V1.72101500',
      'MANTENIMIENTO DE LAS INSTALACIONES DE LA POLICIA METROPOLITANA, VIVIENDAS FISCALES Y DEMAS UNIDADES',
      TERMINOS_NEG)
    expect(c.veredicto).toBe('si')
    expect(c.senal).toBe('codigo_en_familia')
  })

  it('las aguas lluvias no tapan una obra nuestra ni rescatan un acueducto', () => {
    const cubierta = clasificarProceso('V1.72101500',
      'MANTENIMIENTO DE LA CUBIERTA Y CANALES DE AGUAS LLUVIAS DE LA SEDE', TERMINOS_NEG)
    expect(cubierta.veredicto).toBe('si')
    const redes = clasificarProceso('V1.72101500',
      'CONSTRUCCION DE REDES DE AGUAS LLUVIAS Y LINEA DE CONDUCCION DEL ACUEDUCTO', TERMINOS_NEG)
    expect(redes.senal).toBe('objeto_fuera_de_alcance')
  })

  it('las reglas de entrada también descartan en el radar', () => {
    for (const objeto of [
      'MEJORAMIENTO DE LA VIA QUE CONDUCE DEL CASCO URBANO A LA VEREDA SALINAS',
      'SUMINISTRO DE MATERIALES PARA EL MANTENIMIENTO DE LA SEDE',
    ]) {
      const c = clasificarProceso('V1.72101500', objeto, TERMINOS_NEG)
      expect(c.senal, objeto).toBe('objeto_fuera_de_alcance')
    }
  })

  it('el departamento que nombra el objeto manda sobre el de la entidad', () => {
    const contexto = { departamento: 'Distrito Capital de Bogotá', presupuesto: 8_000_000, anio: 2026 }
    const lejos = clasificarProceso('V1.72101500',
      'ADECUACION Y MANTENIMIENTO DE LA SEDE DE LA DELEGACION DEPARTAMENTAL DEL CAQUETA',
      TERMINOS_NEG, contexto)
    expect(lejos.veredicto).toBe('no')
    expect(lejos.senal).toBe('fuera_de_territorio')
    const aqui = clasificarProceso('V1.72101500',
      'ADECUACION Y MANTENIMIENTO DE LA SEDE PRINCIPAL', TERMINOS_NEG, contexto)
    expect(aqui.veredicto).toBe('si')
  })

  it('el departamento del objeto no mete lo que la entidad dejaba afuera', () => {
    const c = clasificarProceso('V1.72101500',
      'CERCA ELECTRICA DE LA SEDE DE LA CORPORACION AUTONOMA REGIONAL DEL ALTO MAGDALENA',
      TERMINOS_NEG, { departamento: 'Huila', presupuesto: 8_000_000, anio: 2026 })
    expect(c.senal).toBe('fuera_de_territorio')
  })

  it('la interventoría NO la saca el filtro, y queda marcada en toda rama', () => {
    const dentro = clasificarProceso(
      'V1.72101500', 'INTERVENTORIA AL MEJORAMIENTO DE LA SEDE', TERMINOS_NEG)
    expect(dentro.veredicto).toBe('si')
    expect(dentro.es_interventoria).toBe(true)

    // La de vías la decide una persona: NEG no persigue vías.
    const vial = clasificarProceso(
      'V1.72101500', 'INTERVENTORIA AL MEJORAMIENTO DE LA MALLA VIAL', TERMINOS_NEG)
    expect(vial.senal).toBe('objeto_por_verificar')
    expect(vial.es_interventoria).toBe(true)

    // Y también cuando el proceso se descarta por OTRO motivo: la marca
    // describe el objeto, no el veredicto.
    const fuera = clasificarProceso(
      'V1.43211500', 'INTERVENTORIA A LA CONSTRUCCION DE ANDENES', TERMINOS_NEG)
    expect(fuera.veredicto).toBe('no')
    expect(fuera.es_interventoria).toBe(true)
  })
})
