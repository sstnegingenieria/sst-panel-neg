/**
 * LA FRONTERA DEL RADAR — cuatro zonas, un piso por zona, un umbral con año
 * y una sola decisión (ampliación del 27-dic-2026, A0 del mismo día).
 *
 * Lo que estos tests cuidan no es que las listas tengan los nombres de hoy
 * —eso cambia— sino las invariantes que hacen que la frontera se pueda mover
 * sin que nadie se entere de nada:
 *
 *  1. Un departamento está en UNA zona y nada más. Un nombre repetido en dos
 *     listas haría que mover un departamento fuera moverlo a medias.
 *  2. Los nombres son LITERALES de SECOP. La consulta los manda tal cual en
 *     un `in(...)`: una tilde de menos y ese departamento deja de existir para
 *     el radar, sin un solo error.
 *  3. El umbral contesta SIEMPRE, y dice con qué año contestó.
 *  4. «Supera el umbral» es estrictamente mayor.
 *  5. Presupuesto cero o ilegible no entra en el resto del país — y se
 *     distingue de «bajo el umbral», que es otra cosa.
 *  6. **El piso depende de la zona, y es INCLUSIVE** (A0): $80.000.000
 *     exactos entran en Antioquia y el Caribe; $79.999.999 no. Esta es la
 *     asimetría con el umbral —que es estrictamente mayor— y existe porque
 *     una la escribió una norma y la otra una decisión de negocio.
 *
 * ── LA PRUEBA DE FRONTERA USA UN CENTINELA, NO UN DEPARTAMENTO ───────────
 * Hasta el 27-dic-2026 el caso «no entra ni siquiera por encima del umbral»
 * se probaba con Valle del Cauca, que entonces estaba excluido por decisión
 * de negocio. Ese departamento se MUDÓ dos veces en tres semanas (Antioquia →
 * Atlántico → Valle), y cada mudanza rompió el test sin que nada estuviera
 * mal. Ahora el caso se prueba con `No Definido` y con un nombre inventado:
 * ninguna decisión de negocio los puede mover, porque no son lugares.
 */
import { describe, it, expect } from 'vitest'
import {
  ZONA_PRINCIPAL, ZONA_AMPLIADA, ZONA_CON_VIAJE, RESTO_DEL_PAIS,
  DEPARTAMENTOS_NEG, UMBRAL_MIPYME_POR_ANIO, PISO_POR_ZONA_COP,
  umbralMipyme, zonaDe, admisionPorZona, avisarLimitacionMipyme,
  esTerritorioNeg, esZonaPrincipal, SEMAFORO_VERSION,
  pisoDeZona, bajoElPisoDeZona, valorPorConfirmar,
} from '../semaforo'
import { anioDeHoy } from '../secopMapeo'

const ANIO = 2026
const UMBRAL = 511_708_497

/** Los 33 valores reales de `departamento_entidad` medidos en `p6dx-8zbt`. */
const LITERALES_SECOP = [
  'Amazonas', 'Antioquia', 'Arauca', 'Atlántico', 'Bolívar', 'Boyacá', 'Caldas',
  'Caquetá', 'Casanare', 'Cauca', 'Cesar', 'Chocó', 'Cundinamarca',
  'Distrito Capital de Bogotá', 'Córdoba', 'Guainía', 'Guaviare', 'Huila',
  'La Guajira', 'Magdalena', 'Meta', 'Nariño', 'Norte de Santander', 'Putumayo',
  'Quindío', 'Risaralda', 'San Andrés, Providencia y Santa Catalina', 'Santander',
  'Sucre', 'Tolima', 'Valle del Cauca', 'Vaupés', 'Vichada',
]

describe('las zonas son disjuntas y completas', () => {
  it('ningún departamento está en dos listas a la vez', () => {
    const todas = [
      ...ZONA_PRINCIPAL, ...ZONA_AMPLIADA, ...ZONA_CON_VIAJE, ...RESTO_DEL_PAIS,
    ]
    expect(new Set(todas).size).toBe(todas.length)
  })

  it('EL QUE IMPORTA: cada departamento cae en exactamente una zona', () => {
    // Mover un departamento de zona es MOVER su nombre. Si quedara en dos
    // listas, `zonaDe` contestaría la primera que encuentre y el piso aplicado
    // sería el de una zona que alguien creyó haber dejado atrás — y las dos
    // lecturas del código se leerían como vigentes.
    for (const d of DEPARTAMENTOS_NEG) {
      const z = zonaDe(d)
      const enLista = [
        ZONA_PRINCIPAL.includes(d as never), ZONA_AMPLIADA.includes(d as never),
        ZONA_CON_VIAJE.includes(d as never), RESTO_DEL_PAIS.includes(d as never),
      ].filter(Boolean).length
      expect(enLista, d).toBe(1)
      expect(z, d).not.toBe('fuera')
      expect(esTerritorioNeg(d), d).toBe(true)
    }
  })

  it('la frontera de ingesta es exactamente la unión de las cuatro zonas', () => {
    expect([...DEPARTAMENTOS_NEG].sort()).toEqual(
      [...ZONA_PRINCIPAL, ...ZONA_AMPLIADA, ...ZONA_CON_VIAJE,
        ...RESTO_DEL_PAIS].sort())
  })

  it('cubren los 33 departamentos reales de SECOP, sin sobrar ninguno', () => {
    // Si sobra un nombre, es un literal inventado que nunca va a coincidir;
    // si falta, es un departamento que el radar no mira y nadie decidió.
    const declarados = [
      ...ZONA_PRINCIPAL, ...ZONA_AMPLIADA, ...ZONA_CON_VIAJE, ...RESTO_DEL_PAIS,
    ].sort()
    expect(declarados).toEqual([...LITERALES_SECOP].sort())
  })

  it('`No Definido` NO es un departamento y no entra por «resto del país»', () => {
    // La fuente lo trae como si lo fuera (390 filas en la ventana medida). Un
    // «todos menos …» lo habría dejado pasar como resto del país.
    //
    // ESTE es el caso de frontera desde A0, y con un valor enorme: ni el
    // umbral más alto lo mete. Un centinela no se muda de zona porque una
    // decisión de negocio cambie — que es lo que le pasó tres veces al
    // departamento que antes hacía este papel.
    expect(zonaDe('No Definido')).toBe('fuera')
    const a = admisionPorZona({ departamento: 'No Definido', presupuesto: 9e12, anio: ANIO })
    expect(a.entra).toBe(false)
    expect(a.motivo).toBe('fuera_del_territorio')
    expect(esTerritorioNeg('No Definido')).toBe(false)
  })

  it('un nombre INVENTADO tampoco entra, por mucho que valga', () => {
    // El complemento del anterior: `No Definido` es un centinela real de la
    // fuente, esto es cualquier basura. Las dos tienen que caer igual.
    for (const d of ['Departamento del Sol', '', '   ', '12345']) {
      expect(zonaDe(d), d).toBe('fuera')
      expect(admisionPorZona({ departamento: d, presupuesto: 9e12, anio: ANIO }).motivo, d)
        .toBe('fuera_del_territorio')
    }
  })

  it('la zona PRINCIPAL sigue siendo solo Bogotá y Cundinamarca', () => {
    // El amarillo `LIMITACION_MIPYME` del semáforo cuelga de esto. Si la lista
    // creciera, un proceso limitado al territorio saldría verde en una ciudad
    // donde NEG no puede ni presentarse.
    expect([...ZONA_PRINCIPAL]).toEqual(['Distrito Capital de Bogotá', 'Cundinamarca'])
    expect(esZonaPrincipal('Boyacá')).toBe(false)
    expect(esZonaPrincipal('Atlántico')).toBe(false)
    expect(esZonaPrincipal('cundinamarca')).toBe(true)   // normaliza
  })

  it('el Caribe completo y Antioquia están en la zona CON VIAJE', () => {
    for (const d of ['Antioquia', 'Atlántico', 'Bolívar', 'Magdalena', 'Cesar',
      'La Guajira', 'Córdoba', 'Sucre']) {
      expect(zonaDe(d), d).toBe('viaje')
    }
  })

  it('Boyacá se quedó en la AMPLIADA, y es la única', () => {
    // No es un detalle de lista: es la razón de que la zona con viaje exista.
    // Boyacá está más lejos que medio Cundinamarca y sin embargo tiene el piso
    // bajo, porque hay cuadrilla permanente en Tunja. Lo que decide no es el
    // mapa, es dónde hay gente nuestra.
    expect([...ZONA_AMPLIADA]).toEqual(['Boyacá'])
    expect(zonaDe('Boyacá')).toBe('ampliada')
    expect(pisoDeZona('Boyacá')).toBe(20_000_000)
    expect(pisoDeZona('Antioquia')).toBe(80_000_000)
  })

  it('Valle del Cauca y Santander están en el RESTO DEL PAÍS', () => {
    // Aclaración de Giovanny del 27-dic-2026: no es que no entren, es que
    // entran solo por encima del umbral. Reemplaza el «cero de Valle y
    // Santander» de la decisión de unas horas antes.
    expect(zonaDe('Valle del Cauca')).toBe('resto')
    expect(zonaDe('Santander')).toBe('resto')
    expect(esTerritorioNeg('Valle del Cauca')).toBe(true)
    expect(esTerritorioNeg('Santander')).toBe(true)
  })

  it('Norte de Santander no se confunde con Santander', () => {
    // Comparten prefijo; una comparación por «empieza con» los habría unido.
    // Hoy los dos caen en «resto», así que el riesgo no se vería por la zona:
    // se ve en que los dos están declarados, por separado, en la lista.
    expect(zonaDe('Norte de Santander')).toBe('resto')
    expect(RESTO_DEL_PAIS).toContain('Norte de Santander')
    expect(RESTO_DEL_PAIS).toContain('Santander')
  })

  it('reconoce los nombres sin tildes y en cualquier caja', () => {
    expect(zonaDe('ATLANTICO')).toBe('viaje')
    expect(zonaDe('bolivar')).toBe('viaje')
    expect(zonaDe('cordoba')).toBe('viaje')
    expect(zonaDe('norte de santander')).toBe('resto')
    expect(zonaDe('valle del cauca')).toBe('resto')
  })
})

describe('el umbral es configuración con año', () => {
  it('2026 es el valor publicado por Colombia Compra Eficiente', () => {
    expect(UMBRAL_MIPYME_POR_ANIO[2026]).toBe(UMBRAL)
  })

  it('EL DE 2026 YA ES HISTORIA Y NO SE TOCA', () => {
    // Cambiarlo reescribiría con qué cifra se decidió lo que ya se decidió.
    // Un año nuevo se AGREGA; ninguno se corrige.
    const u = umbralMipyme(2026)
    expect(u.valor).toBe(UMBRAL)
    expect(u.anio_fuente).toBe(2026)
    expect(u.es_del_anio).toBe(true)
  })

  it('un año sin publicar cae al más reciente Y LO DICE', () => {
    // 2027 todavía no está publicado al 27-dic-2026. Lo que no puede pasar es
    // que conteste con cara de dato del año: `es_del_anio` es la diferencia
    // entre «este es el umbral de 2027» y «uso el de 2026 mientras tanto».
    const u = umbralMipyme(2027)
    expect(u.valor).toBe(UMBRAL)
    expect(u.anio_fuente).toBe(2026)
    expect(u.es_del_anio).toBe(false)
  })

  it('jamás contesta 0 ni Infinity', () => {
    // Un 0 dejaría entrar al país entero; un Infinity lo dejaría todo afuera.
    for (const a of [1999, 2025, 2026, 2027, 2040]) {
      const u = umbralMipyme(a)
      expect(u.valor, String(a)).toBe(UMBRAL)
      expect(Number.isFinite(u.valor), String(a)).toBe(true)
      expect(u.valor, String(a)).toBeGreaterThan(0)
    }
  })

  it('cuando se publique 2027, contestar con él es agregar UNA línea', () => {
    // Fija el contrato del mapa: la función no sabe nada de años concretos.
    const mapa: Record<number, number> = { ...UMBRAL_MIPYME_POR_ANIO, 2027: 600_000_000 }
    const publicados = Object.keys(mapa).map(Number).sort((a, b) => a - b)
    expect(publicados[publicados.length - 1]).toBe(2027)
    expect(mapa[2027]).toBe(600_000_000)
  })

  it('el año por defecto es el de Bogotá, no el de UTC', () => {
    // El 31 de diciembre a las 7 p. m. en Bogotá ya es 1 de enero en UTC, y el
    // umbral del año entrante todavía no está publicado.
    expect(anioDeHoy(new Date('2027-01-01T02:00:00Z'))).toBe(2026)
    expect(anioDeHoy(new Date('2027-01-01T06:00:00Z'))).toBe(2027)
    expect(anioDeHoy(new Date('2026-12-27T17:00:00Z'))).toBe(2026)
  })
})

describe('admisionPorZona — el único lugar donde se decide', () => {
  const resto = (presupuesto: number) =>
    admisionPorZona({ departamento: 'Meta', presupuesto, anio: ANIO })

  it('las zonas con piso entran sin mirar el umbral', () => {
    // Sucre pide $80M: con $25M no alcanza, así que acá va con $100M. Ese es
    // justamente el cambio de A0 y por eso el caso no es uniforme.
    const casos: Array<[string, number]> = [
      ['Distrito Capital de Bogotá', 25_000_000],
      ['Boyacá', 25_000_000],
      ['Sucre', 100_000_000],
    ]
    for (const [d, v] of casos) {
      const a = admisionPorZona({ departamento: d, presupuesto: v, anio: ANIO })
      expect(a.entra, d).toBe(true)
      expect(a.motivo, d).toBe('zona_sobre_el_piso')
      expect(a.umbral, d).toBeNull()   // ni se consultó
    }
  })

  it('el resto del país entra SOLO por encima del umbral', () => {
    expect(resto(UMBRAL + 1).entra).toBe(true)
    expect(resto(UMBRAL + 1).motivo).toBe('sobre_el_umbral')
    expect(resto(1_000_000_000).entra).toBe(true)
  })

  it('EXACTAMENTE el umbral NO entra: «supera» es estrictamente mayor', () => {
    // La norma dice «menor a USD 125.000» y el umbral ES ese valor en pesos:
    // un proceso que vale justo eso todavía se puede limitar a MiPymes.
    const a = resto(UMBRAL)
    expect(a.entra).toBe(false)
    expect(a.motivo).toBe('bajo_el_umbral')
  })

  it('por debajo del umbral no entra, y el motivo lo dice', () => {
    const a = resto(100_000_000)
    expect(a.entra).toBe(false)
    expect(a.motivo).toBe('bajo_el_umbral')
    expect(a.umbral?.valor).toBe(UMBRAL)
  })

  it('presupuesto cero o ilegible NO ENTRA, pero con motivo PROPIO', () => {
    // «No sé cuánto vale» no es «vale poco». El mapeo guarda 0 ante cualquier
    // problema de lectura, así que un 0 significa que la pregunta del umbral
    // no se puede contestar — y entre dejar entrar a ciegas y no entrar, no
    // entra. El motivo separado es lo que la instrucción mandó CONTAR.
    for (const v of [0, -1, Number.NaN, Number.POSITIVE_INFINITY * 0]) {
      const a = resto(v)
      expect(a.entra, String(v)).toBe(false)
      expect(a.motivo, String(v)).toBe('sin_presupuesto_legible')
    }
    expect(resto(0).motivo).not.toBe('bajo_el_umbral')
  })

  it('en una zona con piso, un presupuesto ilegible SÍ entra y se MARCA', () => {
    // A0, punto 4: no se descarta por piso. El piso pregunta cuánto vale, y el
    // dato no lo contesta — descartarlo sería decidir con un número que no
    // existe. Entra con motivo propio para poder contarlo aparte.
    for (const v of [0, -1, Number.NaN]) {
      const a = admisionPorZona({ departamento: 'Magdalena', presupuesto: v, anio: ANIO })
      expect(a.entra, String(v)).toBe(true)
      expect(a.motivo, String(v)).toBe('valor_por_confirmar')
    }
  })

  it('los siete motivos son distinguibles entre sí', () => {
    const casos: Array<[string, number, string]> = [
      ['Cundinamarca', 30_000_000, 'zona_sobre_el_piso'],
      ['Cundinamarca', 5_000_000, 'bajo_el_piso_de_zona'],   // entra y se cuenta
      ['Atlántico', 100_000_000, 'zona_sobre_el_piso'],
      ['Atlántico', 30_000_000, 'bajo_el_piso_de_zona'],
      ['Atlántico', 0, 'valor_por_confirmar'],
      ['Meta', UMBRAL + 1, 'sobre_el_umbral'],
      ['Meta', 30_000_000, 'bajo_el_umbral'],
      ['Meta', 0, 'sin_presupuesto_legible'],
      ['No Definido', 9e12, 'fuera_del_territorio'],
    ]
    for (const [dep, pre, motivo] of casos) {
      expect(admisionPorZona({ departamento: dep, presupuesto: pre, anio: ANIO }).motivo,
        `${dep} $${pre}`).toBe(motivo)
    }
  })

  it('«no se sabe» y «es poco» NO se confunden: son motivos distintos', () => {
    // El mapeo guarda 0 ante cualquier problema de lectura. Si el orden dentro
    // de `admisionPorZona` se invirtiera, ese 0 saldría etiquetado «bajo el
    // piso» y el nacimiento lo descartaría por un dato que nunca existió.
    const ilegible = admisionPorZona({ departamento: 'Antioquia', presupuesto: 0, anio: ANIO })
    const poco = admisionPorZona({ departamento: 'Antioquia', presupuesto: 1, anio: ANIO })
    expect(ilegible.motivo).toBe('valor_por_confirmar')
    expect(poco.motivo).toBe('bajo_el_piso_de_zona')
  })

  it('EL PISO NO VETA ACÁ: etiqueta, y el que no crea es el nacimiento', () => {
    // Decisión del 3-dic-2026 que A0 no revocó: el piso es de NACIMIENTO, no
    // de ingesta. Si este veredicto empezara a vetar, el reporte de ingesta
    // dejaría de ver estos procesos y el contador de dinero dejado afuera
    // mediría la nada. La frontera de verdad se prueba en `radarCorrida`.
    const a = admisionPorZona({ departamento: 'Antioquia', presupuesto: 30_000_000, anio: ANIO })
    expect(a.entra).toBe(true)
    expect(a.motivo).toBe('bajo_el_piso_de_zona')
    expect(bajoElPisoDeZona('Antioquia', 30_000_000)).toBe(true)
  })
})

describe('A0 — el piso de $80 millones de Antioquia y el Caribe', () => {
  const CARIBE_Y_ANTIOQUIA = ['Antioquia', 'Atlántico', 'Bolívar', 'Magdalena',
    'Cesar', 'La Guajira', 'Córdoba', 'Sucre'] as const
  /**
   * «Entrar» acá = NACER (tener documento). Como el piso no veta en el
   * veredicto de admisión sino en el nacimiento, la pregunta «¿entra?» se
   * contesta con el piso mismo. La prueba de punta a punta —fila de SECOP →
   * plan de escritura— vive en `radarCorrida.test.ts`.
   */
  const admite = (departamento: string, presupuesto: number) =>
    admisionPorZona({ departamento, presupuesto, anio: ANIO }).entra
      && !bajoElPisoDeZona(departamento, presupuesto)

  it('$79.999.999 NO entra y $80.000.000 SÍ, en los ocho', () => {
    // El caso exacto que pidió la instrucción, departamento por departamento:
    // un solo nombre mal escrito en la lista y ese territorio se queda con el
    // piso de $20M sin que nada falle.
    for (const d of CARIBE_Y_ANTIOQUIA) {
      expect(admite(d, 79_999_999), `${d} 79.999.999`).toBe(false)
      expect(admite(d, 80_000_000), `${d} 80.000.000`).toBe(true)
    }
  })

  it('EL PISO ES INCLUSIVE — y es lo contrario del umbral, a propósito', () => {
    // Giovanny dijo «entran DESDE $80.000.000». El umbral, en cambio, es
    // estrictamente mayor porque la norma dice «menor a». Dos reglas con
    // forma parecida y origen distinto: una decisión de negocio y una ley.
    expect(admite('Córdoba', 80_000_000)).toBe(true)
    expect(bajoElPisoDeZona('Córdoba', 80_000_000)).toBe(false)
    expect(bajoElPisoDeZona('Córdoba', 79_999_999)).toBe(true)
    // El umbral, al revés: exactamente el valor NO entra.
    expect(admite('Meta', UMBRAL)).toBe(false)
  })

  it('Bogotá, Cundinamarca y Boyacá siguen desde $20 millones', () => {
    for (const d of ['Distrito Capital de Bogotá', 'Cundinamarca', 'Boyacá']) {
      expect(admite(d, 19_999_999), `${d} 19.999.999`).toBe(false)
      expect(admite(d, 20_000_000), `${d} 20.000.000`).toBe(true)
      expect(admite(d, 25_000_000), `${d} 25.000.000`).toBe(true)
      // Y el piso alto NO se les aplicó por contagio.
      expect(admite(d, 30_000_000), `${d} 30.000.000`).toBe(true)
    }
  })

  it('Boyacá con $25 millones entra — el caso textual de la instrucción', () => {
    expect(admite('Boyacá', 25_000_000)).toBe(true)
    expect(admisionPorZona({ departamento: 'Boyacá', presupuesto: 25_000_000, anio: ANIO })
      .motivo).toBe('zona_sobre_el_piso')
  })

  it('Valle y Santander: justo en el umbral no entran, con un peso más sí', () => {
    // El caso textual de la instrucción. Estos dos pasaron a «resto del país»,
    // así que su frontera es el umbral y no un piso.
    for (const d of ['Valle del Cauca', 'Santander']) {
      expect(admite(d, UMBRAL), `${d} umbral exacto`).toBe(false)
      expect(admite(d, UMBRAL + 1), `${d} umbral + 1`).toBe(true)
      // Y un valor que en Antioquia bastaría, acá no alcanza ni de lejos.
      expect(admite(d, 80_000_000), `${d} 80M`).toBe(false)
    }
  })

  it('el resto del país no tiene piso propio: manda el umbral', () => {
    // Un piso además del umbral sería una segunda compuerta que nunca llega a
    // cerrarse (el umbral es 6 veces el piso más alto), y un número muerto en
    // el código invita a creer que hace algo.
    expect(PISO_POR_ZONA_COP.resto).toBe(0)
    expect(pisoDeZona('Meta')).toBe(0)
    expect(bajoElPisoDeZona('Meta', 1_000)).toBe(false)
    expect(valorPorConfirmar('Meta', 0)).toBe(false)
  })

  it('el piso por zona cubre TODAS las zonas, sin huecos', () => {
    // Un `Record` incompleto daría `undefined`, y `undefined < n` es false:
    // una zona sin piso declarado dejaría entrar todo sin un solo error.
    for (const d of DEPARTAMENTOS_NEG) {
      expect(typeof pisoDeZona(d), d).toBe('number')
      expect(Number.isFinite(pisoDeZona(d)), d).toBe(true)
    }
    expect(PISO_POR_ZONA_COP.fuera).toBe(0)
  })

  it('un valor ilegible no queda bajo el piso en NINGUNA zona', () => {
    for (const d of [...CARIBE_Y_ANTIOQUIA, 'Boyacá', 'Cundinamarca', 'Meta']) {
      for (const v of [0, -1, null, undefined, Number.NaN]) {
        expect(bajoElPisoDeZona(d, v), `${d} ${String(v)}`).toBe(false)
      }
    }
  })

  it('`valorPorConfirmar` solo aplica donde hay piso', () => {
    expect(valorPorConfirmar('Antioquia', 0)).toBe(true)
    expect(valorPorConfirmar('Antioquia', null)).toBe(true)
    expect(valorPorConfirmar('Antioquia', 1)).toBe(false)
    expect(valorPorConfirmar('Boyacá', 0)).toBe(true)
    expect(valorPorConfirmar('Meta', 0)).toBe(false)        // manda el umbral
    expect(valorPorConfirmar('No Definido', 0)).toBe(false) // no es territorio
  })
})

describe('el aviso de limitación a MiPymes', () => {
  const avisa = (departamento: string, presupuesto: number) =>
    avisarLimitacionMipyme({ departamento, presupuesto, anio: ANIO })

  it('NO avisa en la zona principal: allá la limitación juega a favor', () => {
    expect(avisa('Distrito Capital de Bogotá', 30_000_000)).toBe(false)
    expect(avisa('Cundinamarca', 30_000_000)).toBe(false)
  })

  it('avisa fuera de la zona principal cuando está bajo el umbral', () => {
    expect(avisa('Boyacá', 30_000_000)).toBe(true)
    expect(avisa('Atlántico', 30_000_000)).toBe(true)
    expect(avisa('Meta', 30_000_000)).toBe(true)
  })

  it('NO avisa por encima del umbral: ahí no se puede limitar', () => {
    expect(avisa('Boyacá', UMBRAL + 1)).toBe(false)
    expect(avisa('Atlántico', 1_000_000_000)).toBe(false)
  })

  it('justo en el umbral SÍ avisa, coherente con la admisión', () => {
    expect(avisa('Boyacá', UMBRAL)).toBe(true)
  })

  it('avisa también en Valle y Santander', () => {
    expect(avisa('Valle del Cauca', 30_000_000)).toBe(true)
    expect(avisa('Santander', 30_000_000)).toBe(true)
  })

  it('avisa aunque NUESTRO piso descarte el proceso: describe el PROCESO', () => {
    // $30M en Antioquia no entra por el piso de A0, pero el aviso igual dice
    // la verdad sobre el pliego: la entidad PUEDE limitarlo a MiPymes. El
    // aviso describe lo que la norma habilita, no lo que nosotros decidimos
    // perseguir — mezclar las dos cosas haría que un dato legal dependiera de
    // una preferencia de negocio.
    expect(bajoElPisoDeZona('Antioquia', 30_000_000), 'nuestro piso lo descarta').toBe(true)
    expect(avisa('Antioquia', 30_000_000)).toBe(true)
  })

  it('no avisa sin presupuesto legible ni con departamento desconocido', () => {
    expect(avisa('Boyacá', 0)).toBe(false)
    expect(avisa('No Definido', 30_000_000)).toBe(false)
    expect(avisa('', 30_000_000)).toBe(false)
  })

  it('NO ES EL SEMÁFORO: su versión no se movió', () => {
    // Es un aviso derivado al leer, sobre datos que ya están en el documento.
    // No se guarda y no recalcula nada: por eso v1.2 sigue siendo v1.2.
    expect(SEMAFORO_VERSION).toBe('v1.2')
  })
})
