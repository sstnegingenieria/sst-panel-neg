/**
 * EL CÓDIGO AJENO NO BASTA PARA BOTAR
 *
 * Los objetos son de procesos reales que se caían solo por el código que
 * escogió la entidad, y de los falsos positivos que aparecieron al medir la
 * regla contra 60 días de datos abiertos.
 */

import { describe, it, expect } from 'vitest'
import { esObraSobreEdificacionOTorre, hablaDeEspacioPublico, leerObjeto } from '../filtroObjeto'
import { clasificarProceso, FAMILIAS_RUP_NEG, sePersiste } from '../secopMapeo'
import { planearLote, indicePorNoticeUid } from '../puertaLote'
import { repartirRadar, CAPITAL_DE_TRABAJO_NEG_COP } from '../bandejaLicitaciones'
import type { LicitacionConId } from '../bandejaLicitaciones'
import { TERMINOS_NEG } from '../../../types/sigp/vocabularioNeg'

const clasificar = (categoria: string | null, objeto: string) =>
  clasificarProceso(categoria, objeto, TERMINOS_NEG, {
    departamento: 'Cundinamarca', presupuesto: 500_000_000, anio: 2026,
  })

const FACATATIVA = 'CONTRATAR LA EJECUCIÓN DE OBRAS DE ADECUACIÓN, AMPLIACIÓN, REFORZAMIENTO ESTRUCTURAL Y OBRAS COMPLEMENTARIAS PARA GARANTIZAR EL FUNCIONAMIENTO DE LA INFRAESTRUCTURA DESTINADA AL BIENESTAR ANIMAL EN EL MUNICIPIO DE FACATATIVÁ.'
const FUNDACION_SEDE = 'MEJORAMIENTO Y ADECUACIÔN EN LA IED FRANCISCO DE PAULA SANTANDER SEDE SAN MARTÍN DE PORRES EN EL MUNICIPIO DE FUNDACIÓN'
const FUNDACION_VIDA = 'ADECUACIÓN Y MEJORAMIENTO DEL CENTRO DE VIDA DEL ADULTO MAYOR UBICADO EN EL CASCO URBANO DEL MUNICIPIO DE FUNDACIÓN, MAGDALENA.'
const RIOHACHA = 'MEJORAMIENTO DE INFRAESTRUCTURA DEPORTIVA CANCHA DEPORTIVA CORREGIMIENTO DE GALÁN - RIOHACHA'
const FUQUENE = 'MANTENIMIENTO, REHABILITACIÓN Y ADECUACIÓN DE LA INFRAESTRUCTURA FÍSICA DESTINADA PARA EL ALMACENAMIENTO DEL ARCHIVO DE LA ALCALDIA MUNICIPAL DEL MUNICIPIO DE FÚQUENE, CUNDINAMARCA'
const SIMIJACA = 'CONSTRUCCIÓN Y ADECUACIÓN DE SALA EDUCATIVA INTERACTIVA EN EL MUNICIPIO DE SIMIJACA, CUNDINAMARCA'
const TORRE = 'ADECUACIÓN DE LA TORRE DE COMUNICACIONES DE LA POLICÍA EN EL SECTOR ALTO DE NEBLINAS, ZONA RURAL DEL MUNICIPIO PUERTO GAITÁN, META'
const SOGAMOSO = 'CONSTRUCCIÓN DE ESPACIO PUBLICO CON CICLO INFRAESTRUCTURA LA PRADERA TERCERA ETAPA'

describe('la familia 7212 entra por código', () => {
  it('está entre las familias del RUP', () => {
    expect(FAMILIAS_RUP_NEG).toContain('V1.7212')
  })

  it.each([
    ['V1.72121400', FACATATIVA], ['V1.72121400', FUNDACION_SEDE],
    ['V1.72121400', FUNDACION_VIDA], ['V1.72121400', RIOHACHA],
    ['V1.72121008', FUQUENE],
  ])('%s entra como código de la familia', (codigo, objeto) => {
    expect(clasificar(codigo, objeto).senal).toBe('codigo_en_familia')
  })

  it('el filtro por objeto sigue mandando para sacar', () => {
    const c = clasificar('V1.72121500',
      'OPTIMIZACIÓN DE LA PLANTA DE TRATAMIENTO DE AGUA POTABLE DEL MUNICIPIO')
    expect(c.senal).toBe('objeto_fuera_de_alcance')
  })
})

describe('código ajeno, objeto de obra: a «Por verificar»', () => {
  it.each([
    // Sin el «, META»: el departamento del objeto manda y la sacaría por territorio.
    ['V1.86141700', SIMIJACA], ['V1.22101500', TORRE.replace(', META', '')], ['V1.72141000', SOGAMOSO],
  ])('%s se queda a la vista', (codigo, objeto) => {
    const c = clasificar(codigo, objeto)
    expect(c.senal).toBe('obra_con_codigo_ajeno')
    expect(sePersiste(c.veredicto)).toBe(true)
  })

  it.each([
    'MANTENIMIENTO Y ADECUACIÓN DE LAS INSTITUCIONES EDUCATIVAS OFICIALES DEL MUNICIPIO',
    'MANTENIMIENTO PREVENTIVO Y CORRECTIVO DE LA ESTACIÓN DE POLICÍA DEL MUNICIPIO',
    'REALIZAR A PRECIOS UNITARIOS FIJOS SIN FÓRMULA DE REAJUSTE LAS OBRAS DE MANTENIMIENTO DE LAS SEDES DE LA ENTIDAD',
    'REALIZAR EL MANTENIMIENTO ESPECIALIZADO DEL MADERAMEN DEL COLISEO DE LA VILLA OLÍMPICA',
    'ADQUISICIÓN, MONTAJE Y MANTENIMIENTO A TORRES DE TELECOMUNICACIONES DE LAS REDES DE MONITOREO',
  ])('obra: %s', objeto => {
    expect(esObraSobreEdificacionOTorre(objeto)).toBe(true)
  })

  it.each([
    'MANTENIMIENTO CORRECTIVO DE SILLAS ERGONÓMICAS DE LAS SEDES DE LA SECRETARÍA',
    'MANTENIMIENTO PREVENTIVO DE 32 DESFIBRILADORES UBICADOS EN LAS SEDES DE LA ENTIDAD',
    'MANTENIMIENTO DE LOS EQUIPOS DEL HOSPITAL MUNICIPAL',
    'MANTENIMIENTO DE ESTUFAS Y NEVERAS DE LAS SEDES DEL MINISTERIO',
    'PRESTAR SERVICIOS PARA EL SOPORTE, MANTENIMIENTO Y ADMINISTRACIÓN DE LA SEDE ELECTRÓNICA',
    'MANTENIMIENTO, PODA Y TALA DE ÁRBOLES PARA LOS INMUEBLES DEL INSTITUTO',
    'SUMINISTRO DE MATERIALES PARA EL MANTENIMIENTO DE LAS SEDES EDUCATIVAS',
    'ADQUISICIÓN DE MOBILIARIO PARA LAS AULAS DE LA INSTITUCIÓN EDUCATIVA',
    'SUMINISTRO DE RADIOS BASE Y ELEMENTOS PARA EL MANTENIMIENTO DE LAS ESTACIONES BASE',
    'PRESTACIÓN DE SERVICIOS PROFESIONALES DE APOYO AL MANTENIMIENTO DE LAS SEDES',
    'MEJORAMIENTO DE LA VÍA QUE CONDUCE A LA ESCUELA DE LA VEREDA EL CEDRO',
  ])('no es obra sobre una edificación: %s', objeto => {
    expect(esObraSobreEdificacionOTorre(objeto)).toBe(false)
  })

  it('el objeto que no es obra sigue cayendo por código', () => {
    const c = clasificar('V1.56101500', 'ADQUISICIÓN DE MOBILIARIO PARA LAS AULAS')
    expect(sePersiste(c.veredicto)).toBe(false)
  })
})

describe('72141000: solo el espacio público', () => {
  it.each([
    'CONSTRUCCIÓN DE ANDENES EN EL CASCO URBANO',
    'MEJORAMIENTO DEL PARQUE PRINCIPAL DEL MUNICIPIO',
    'ADECUACIÓN DE LA PLAZOLETA CENTRAL',
  ])('se queda: %s', objeto => {
    expect(hablaDeEspacioPublico(objeto)).toBe(true)
    expect(clasificar('V1.72141000', objeto).senal).toBe('obra_con_codigo_ajeno')
  })

  it.each([
    'MEJORAMIENTO DE LA VÍA QUE CONDUCE DEL CASCO URBANO A LA VEREDA VOLCÁN',
    'CONSTRUCCIÓN DE PAVIMENTO EN CONCRETO RÍGIDO',
    'CONSTRUCCIÓN DEL PUENTE VEHICULAR SOBRE EL RÍO FRÍO',
  ])('vías y pavimento, fuera: %s', objeto => {
    expect(sePersiste(clasificar('V1.72141000', objeto).veredicto)).toBe(false)
  })
})

describe('72141100: también el espacio público', () => {
  it.each([
    'CONSTRUCCIÓN, REHABILITACIÓN Y ADECUACIÓN DE ESPACIO PÚBLICO EN EL SECTOR DE LA PAZ',
    'CONSTRUCCIÓN DE PARQUE RECREATIVO EN EL MUNICIPIO DE FONSECA',
    'CONSTRUCCIÓN DE ANDENES EN EL CASCO URBANO',
  ])('se queda: %s', objeto => {
    expect(clasificar('V1.72141100', objeto).senal).toBe('obra_con_codigo_ajeno')
  })

  it.each([
    'MEJORAMIENTO DE LA VÍA QUE CONDUCE DEL CASCO URBANO A LA VEREDA VOLCÁN',
    'CONSTRUCCIÓN DE PAVIMENTO EN CONCRETO RÍGIDO',
    'MEJORAMIENTO DE LA VÍA QUE CONDUCE AL PARQUE NATURAL',
  ])('vías y pavimento, fuera: %s', objeto => {
    expect(sePersiste(clasificar('V1.72141100', objeto).veredicto)).toBe(false)
  })
})

describe('el botón no mira el código y ya los deja nacer', () => {
  const objetos = [FACATATIVA, FUNDACION_SEDE, FUNDACION_VIDA, RIOHACHA, FUQUENE, SIMIJACA, TORRE, SOGAMOSO]

  it.each(objetos)('%s', objeto => {
    expect(leerObjeto(objeto).veredicto).toBe('adentro')
    const plan = planearLote({
      turno_id: 't', ok: true, motivo: null,
      procesos: [{
        id_secop: 'CO1.NTC.11408169', referencia: 'SA-001-2026',
        referencia_sin_fase: 'SA-001-2026', entidad: 'ALCALDIA DE CHIA',
        descripcion: objeto, fase: 'Presentación de oferta', estado: 'Publicado',
        publicacion_iso: '2026-12-23T15:21:00-05:00', cuantia_cop: 600_000_000,
        ofertas_desde_iso: '2099-01-15T12:00:00-05:00',
        palabra_origen: 'mejoramiento', url_ficha: '', sin_identificador: false,
      }],
    }, indicePorNoticeUid([]))
    expect(plan.renglones[0].destino).toBe('nace')
  })
})

describe('el Radar los separa en su propio grupo', () => {
  it('los dudosos, por código o por objeto, van a porVerificar y no a vigentes', () => {
    const doc = (id: string, senal: string) => ({
      id, numero_proceso: id, estado: 'detectada', entidad: { nombre: 'x', departamento: 'Cundinamarca' },
      cronograma: { cierre: null, publicacion: null, manifestacion: null, sorteo: null },
      radar: { senal, origen_fecha: 'publicacion' },
    }) as unknown as LicitacionConId
    const r = repartirRadar(
      [doc('a', 'obra_con_codigo_ajeno'), doc('b', 'codigo_en_familia'),
        doc('c', 'objeto_por_verificar')], '2026-12-29', 8)
    expect(r.porVerificar.map(l => l.id).sort()).toEqual(['a', 'c'])
    expect([...r.vigentes, ...r.noAlcanza.map(x => x.l), ...r.sinFecha].map(l => l.id))
      .toEqual(['b'])
  })

  it('lo que supera la capacidad de NEG va aparte, con o sin fecha, y no encabeza', () => {
    const doc = (id: string, presupuesto: number, publicacion: unknown, senal = 'codigo_en_familia') => ({
      id, consecutivo: '', numero_proceso: id, estado: 'detectada', presupuesto_oficial: presupuesto,
      entidad: { nombre: 'x', departamento: 'Cundinamarca' },
      cronograma: { cierre: null, publicacion, manifestacion: null, sorteo: null },
      radar: { senal, origen_fecha: publicacion ? 'publicacion' : 'ninguna' },
    }) as unknown as LicitacionConId
    const hoy = { toDate: () => new Date('2026-12-29T12:00:00Z'), toMillis: () => 1 }
    const r = repartirRadar([
      doc('grande', 5_000_000_000, hoy), doc('grande-sin-fecha', 2_000_000_000, null),
      doc('grande-dudoso', 2_000_000_000, hoy, 'obra_con_codigo_ajeno'),
      doc('normal', CAPITAL_DE_TRABAJO_NEG_COP, hoy), doc('sin-valor', 0, hoy),
    ], '2026-12-29', 8)
    expect(r.sobreCapacidad.map(l => l.id).sort())
      .toEqual(['grande', 'grande-dudoso', 'grande-sin-fecha'])
    expect([...r.sinFecha, ...r.vigentes, ...r.porVerificar,
      ...r.noAlcanza.map(x => x.l)].map(l => l.id).sort()).toEqual(['normal', 'sin-valor'])
  })
})
