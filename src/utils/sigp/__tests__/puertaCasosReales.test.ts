/**
 * LAS FILAS DE UNA LECTURA REAL
 *
 * Textos tal como los muestra el listado del buscador (cortado donde él corta).
 * Se les pone un plazo abierto a todas: acá se prueba qué hace el objeto, no el
 * plazo, que tiene sus propias pruebas.
 */
import { describe, expect, it } from 'vitest'
import { indicePorNoticeUid, planearLote } from '../puertaLote'

const AHORA = new Date('2026-12-29T22:12:00-05:00')

type Caso = readonly [string, 'nace' | 'excluido' | 'por_verificar', string,
  string, string, number | null, string]

function leer([referencia, , , entidad, descripcion, cuantia_cop, palabra_origen]: Caso) {
  return planearLote({
    turno_id: 't',
    procesos: [{
      id_secop: 'CO1.NTC.9100001', referencia, referencia_sin_fase: referencia,
      entidad, descripcion, fase: 'Presentación de oferta', estado: 'Publicado',
      publicacion_iso: '2026-12-29T12:00:00-05:00',
      ofertas_desde_iso: '2027-01-15T12:00:00-05:00',
      cuantia_cop, palabra_origen,
    }],
  }, indicePorNoticeUid([]), {}, AHORA).renglones[0]
}

const BASURA: readonly Caso[] = [
  ['LP-MP-009-2026', 'excluido', 'vías',
    'MUNICIPIO DE PLATO',
    'ADECUACIÓN VIAL DE LA CARRERA 19A ENTRE CALLE 13 Y CALLE 15, EN EL MUNICIPIO DE PLATO MAGDALENA',
    865455463, 'obra'],
  ['IT-052-2026', 'excluido', 'interventoría de una obra fuera del alcance',
    'FONDO MIXTO DE ETNOCULTURA Y DESARROLLO SOCIAL -FONPACIFICO',
    'INTERVENTORÍA TÉCNICA, ADMINISTRATIVA, FINANCIERA, JURÍDICA, CONTABLE Y AMBIENTAL DEL PROYECTO MEJORAMIENTO MEDIANTE LA CONSTRUCCIÓN DE PAVIMENTO DE LA VÍA QUE CONDUCE LEIVA - SANTA LUCIA MUNICI',
    1073863727, 'mejoramiento'],
  ['CON-17485', 'excluido', 'interventoría de una obra fuera del alcance',
    'DEPARTAMENTO DE ANTIOQUIA//',
    'INTERVENTORÍA TÉCNICA, ADMINISTRATIVA, AMBIENTAL, FINANCIERA Y LEGAL PARA LAS ACTIVIDADES DE MEJORAMIENTO Y MANTENIMIENTO ORIENTADAS A LA ESTABILIZACIÓN DEL CORREDOR VIAL CANGREJO - ALTAMIRA - SAN JOS',
    1822436216, 'mantenimiento'],
  ['INTERVENTORIA N.024-2026', 'excluido', 'interventoría de una obra fuera del alcance',
    'EMPRESA MUNICIPAL DE DESARROLLO URBANO, RURAL Y MINERO DE REMEDIOS',
    'INTERVENTORÍA TÉCNICA, ADMINISTRATIVA, FINANCIERA, CONTABLE, AMBIENTAL, SOCIAL Y JURÍDICA AL CONTRATO DE OBRA PARA LA CONSTRUCCIÓN DE PAVIMENTO RÍGIDO EN LOS SECTORES DE SAN JOAQUÍN Y MARÍA AUXILIADOR',
    96185099, 'construcción'],
  ['C-274-2026', 'excluido', 'acueducto',
    'ACUEDUCTO METROPOLITANO DE BUCARAMANGA S.A. E.S.P.',
    'El presente contrato tiene por objeto la CONSTRUCCIÓN DE LA LÍNEA DE CONDUCCIÓN DEL DISTRITO VILLABEL BAJO AL TANQUE VILLABEL ALTO EN EL MUNICIPIO DE FLORIDABLANCA PROYECTO 110B',
    2369855797, 'construcción'],
  ['C-271-2026', 'excluido', 'acueducto',
    'ACUEDUCTO METROPOLITANO DE BUCARAMANGA S.A. E.S.P.',
    'El presente contrato tiene por objeto la CONSTRUCCIÓN DE ESTRUCTURA DE PROTECCIÓN, ELEMENTOS DE CONTENCIÓN DE TALUDES Y CANALIZACIÓN DE AGUAS LLUVIAS EN EL TRAZADO DE LA TUBERÍA IMPULSIÓN DE ACERO DE',
    1240385149, 'construcción'],
  ['274-2026', 'excluido', 'saneamiento',
    'EMPRESA DE ACUEDUCTO Y ALCANTARILLADO DE PEREIRA S.A.S. E.S.P.',
    'CONSTRUCCIÓN DE OBRAS DE SANEAMIENTO, ALIVIADEROS, CONEXIÓN AL SISTEMA DE INTERCEPTORES, INCLUYE ACTIVIDADES Y OBRAS COMPLEMENTARIAS EN DIFERENTES ZONAS DEL MUNICIPIO DE PEREIRA',
    2103149904, 'construcción'],
  ['EXP-25-SIGA-1023897', 'excluido', 'servicios de una persona',
    'SECRETARIA DISTRITAL DEL HABITAT-',
    'PRESTAR SERVICIOS PROFESIONALES DESDE EL COMPONENTE ADMINISTRATIVO Y FINANCIERO, PARA APOYAR LA FORMULACIÓN, EJECUCIÓN Y SEGUIMIENTO DE LOS PROYECTOS DE MEJORAMIENTO INTEGRAL DE BARRIOS A CARGO DE LA',
    97500000, 'mejoramiento'],
  ['UNIPEP 2027-001', 'excluido', 'servicios de una persona',
    'DILOF',
    'PRESTACIÓN DE SERVICIOS PROFESIONALES ESPECIALIZADOS PARA LA INVESTIGACIÓN, CONSTRUCCIÓN DE LA MEMORIA HISTÓRICA DE LOS POLICÍAS VÍCTIMAS DE LA TOMA DEL PALACIO DE JUSTICIA (6 Y 7 DE NOVIEMBRE DE 1985',
    null, 'construcción'],
  ['DC-SG-SASI-005-2026', 'excluido', 'compra de materiales o equipos',
    'GOBERNACIÓN DEL CAUCA',
    'EL CONTRATISTA SE OBLIGA CON EL DEPARTAMENTO DEL CAUCA A TRANSFERIR A TÍTULO DE COMPRAVENTA EQUIPOS TECNOLÓGICOS PARA FORTALECER LA INFRAESTRUCTURA TECNOLÓGICA DE LA CASA DE LA MONEDA EN EL MARCO DE L',
    1454225079, 'infraestructura'],
  ['FGRDC-CDRE-009-2026', 'excluido', 'compra de materiales o equipos',
    'FONDO DE GESTION DEL RIESGO DE DESASTRES DEL DEPARTAMENTO DEL CASANARE',
    'ADQUISICIÓN EN EQUIPOS DE RADIO COMUNICACIÓN, TRANSMISIÓN DE DATOS, OBSERVACIÓN AÉREA Y ALIMENTACIÓN ELÉCTRICA PARA FORTALECER LA CAPACIDAD OPERATIVA Y DE RESPUESTA ANTE EMERGENCIAS POR LA TEMPORADA D',
    139180521, 'eléctric'],
  ['Orden de Compra No. 5.4.5-40.1/20260450', 'excluido', 'sonido',
    'UNIVERSIDAD DEL CAUCA',
    'ADQUISICIÓN E INSTALACIÓN DE SISTEMA DE SONIDO, ACCESORIOS ELECTRICOS Y ELMENTOS DE ILUMINACIÓN PARA LOS AUDITORIOS: ANTONIO JOSE LEMÚS Y TORREON DE LA FACULTAD DE CIENCIAS DE LA SALUD Y LA FACULTAD D',
    86345628, 'eléctric'],
  ['SI-ESREY-GRULO-2026-61-1', 'excluido', 'compra de materiales o equipos',
    'ESCUELA DE CARABINEROS PROVINCIA DE VELEZ MAYOR GENERAL MANUEL JOSE LOPEZ GOMEZ',
    'SUMINISTRO DE MATERIALES DE CONSTRUCCIÓN, FERRETERÍA, HERRAMIENTAS, ELEMENTOS ELÉCTRICOS, HIDRÁULICOS Y DEMÁS INSUMOS NECESARIOS PARA EL MANTENIMIENTO PREVENTIVO Y CORRECTIVO DE LA INFRAESTRUCTURA FÍS',
    null, 'mantenimiento'],
  ['PN MECUC SIP 004 2027', 'excluido', 'guadañas',
    'POLICIA METROPOLITANA DE CUCUTA*',
    'SERVICIO DE MANTENIMIENTO PREVENTIVO, CORRECTIVO A TODO COSTO INCLUYENDO REPUESTOS Y MANO DE OBRA PARA LAS PLANTAS ELÉCTRICAS, UPS, MOTOBOMBAS, ELECTROBOMBAS, GUADAÑAS, MOTOSIERRAS Y SOPLADORAS',
    null, 'mantenimiento'],
  ['530-2026-OC', 'excluido', 'jardinería',
    'ESO RIONEGRO S.A.S.',
    'MANTENIMIENTO DE INFRAESTRUCTURA, JARDINES, ZONAS VERDES Y PODA DE SETOS DEL PARQUE PAISAJES DEL AGUA EN EL MARCO DEL CIAD 10.04.00.00-21.16-008-2026.',
    156601999, 'mantenimiento'],
  ['SI-010-2026', 'excluido', 'interadministrativo',
    'DEPARTAMENTO DE CORDOBA',
    'CONTRATO INTERADMINISTRATIVO DE MANDATO SIN REPRESENTACION PARA LA GERENCIA INTEGRAL DEL PROYECTO DENOMINADO "ADECUACION Y REMODELACION DEL COLISEO MIGUEL HAPPY LORA DEL MUNICIPIO DE MONTERIA, DEPARTA',
    2780800000, 'adecuaci'],
  ['DREC 26642 DE 2026', 'excluido', 'interadministrativo',
    'INSTITUCIÓN UNIVERSITARIA ITM',
    'CONTRATO INTERADMINISTRATIVO BAJO LA MODALIDAD DE ADMINISTRACIÓN DELEGADA, ORIENTADO A LA EJECUCIÓN DE LAS OBRAS E INTERVENCIONES REQUERIDAS PARA LA ADECUACIÓN Y MEJORAMIENTO DE LAS SEDES DEL ITM, GAR',
    3113800878, 'adecuaci'],
  ['MB-SA-MC-005-2026', 'por_verificar', 'vivienda',
    'MUNICIPIO DE BELEN.',
    'CONSTRUCCIÓN DE VIVIENDA DE INTERÉS PRIORITARIO',
    120000000, 'construcción'],
]

const BUENOS: readonly Caso[] = [
  ['SA-GB-025-2026', 'por_verificar', 'no dice de qué trata',
    'GOBERNACIÓN DE BOYACÁ',
    'CONTRATO DE OBRA',
    187563668, 'obra'],
  ['FACATATIVA-CM-003-26', 'nace', '',
    'ALCALDIA MUNICIPAL DE FACATATIVA',
    'CONTRATAR LA INTERVENTORIA TÉCNICA, ADMINISTRATIVA, FINANCIERA, SOCIAL Y DE SEGURIDAD Y SALUD EN EL TRABAJO DE LAS OBRAS NECESARIAS PARA LA RENOVACIÓN Y TRANSFORMACIÓN DE LA PLAZA DE MERCADO',
    201654756, 'obra'],
  ['LOP-007-2026', 'nace', '',
    'ALCALDIA DE DIBULLA',
    'CONSTRUCCIÓN DE AULAS PARA EL FORTALECIMIENTO DE LA INFRAESTRUCTURA EDUCATIVA EN EL CORREGIMIENTO DE RÍO ANCHO, MUNICIPIO DE DIBULLA',
    847177133, 'construcción'],
  ['OE 175 DE 2026', 'nace', '',
    'EMPRESA DE DESARROLLO URBANO DE MEDELLIN',
    'MANTENIMIENTOS MENORES, ADECUACIONES Y ACONDICIONAMIENTOS DE LOS ESPACIOS FÍSICOS DE LAS SEDES SOCIALES DE PROPIEDAD DEL DISTRITO DE MEDELLIN, UBICADAS EN EL DISTRITO DE CIENCIA, TECNOLOGÍA E INNOVACI',
    2397705046, 'mantenimiento'],
]

describe('puerta · lo que pasó como nuevo y no era', () => {
  it.each(BASURA)('%s → %s', (...c) => {
    const r = leer(c)
    expect(r.destino).toBe(c[1])
    expect(r.motivo).toContain(c[2])
  })
})

describe('puerta · lo bueno sigue pasando', () => {
  it.each(BUENOS)('%s → %s', (...c) => {
    const r = leer(c)
    expect(r.destino).toBe(c[1])
    if (c[2] !== '') expect(r.motivo).toContain(c[2])
  })
})

describe('puerta · la palabra corta tiene que estar entera', () => {
  const con = (descripcion: string, palabra: string) => leer([
    'X-1', 'nace', '', 'ALCALDIA DE CHIA', descripcion, 90_000_000, palabra])

  it.each([
    ['torre', 'CONTRATAR LOS SERVICIOS DE APOYO OPERATIVO DE PEDRO TORRES'],
    ['torre', 'MANTENIMIENTO DEL PARQUE EL TORRENTE'],
    ['cubierta', 'MANTENIMIENTO DE ZONAS DESCUBIERTAS DEL COLEGIO'],
  ])('«%s» no la trae: %s', (palabra, descripcion) => {
    const r = con(descripcion, palabra)
    expect(r.destino).toBe('excluido')
  })

  it.each([
    'MANTENIMIENTO DE LA TORRE DE COMUNICACIONES DE LA ALCALDIA',
    'MANTENIMIENTO PREVENTIVO DE LAS TORRES DE TELECOMUNICACIONES',
  ])('«torre» sí la trae: %s', descripcion => {
    expect(con(descripcion, 'torre').destino).toBe('nace')
  })

  it('con la descripción cortada no se descarta: se abre la ficha', () => {
    const larga = ('MANTENIMIENTO Y ADECUACION DE LAS INSTALACIONES DE LA SEDE '
      + 'ADMINISTRATIVA Y DE LAS DEMAS DEPENDENCIAS ').padEnd(200, 'DE LA ENTIDAD ')
    expect(con(larga, 'torre').destino).toBe('por_verificar')
  })
})
