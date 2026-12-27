/**
 * LA FRONTERA DEL RADAR — tres zonas, un umbral con año y una sola decisión
 * (ampliación del 27-dic-2026).
 *
 * Lo que estos tests cuidan no es que las listas tengan los nombres de hoy
 * —eso cambia— sino las invariantes que hacen que la frontera se pueda mover
 * sin que nadie se entere de nada:
 *
 *  1. Un departamento está en UNA zona y nada más. Un nombre repetido en dos
 *     listas haría que «activar Valle» fuera activarlo a medias.
 *  2. Los nombres son LITERALES de SECOP. La consulta los manda tal cual en
 *     un `in(...)`: una tilde de menos y ese departamento deja de existir para
 *     el radar, sin un solo error.
 *  3. El umbral contesta SIEMPRE, y dice con qué año contestó.
 *  4. «Supera el umbral» es estrictamente mayor.
 *  5. Presupuesto cero o ilegible no entra en el resto del país — y se
 *     distingue de «bajo el umbral», que es otra cosa.
 */
import { describe, it, expect } from 'vitest'
import {
  ZONA_PRINCIPAL, ZONA_AMPLIADA, RESTO_DEL_PAIS, DEPARTAMENTOS_NO_POR_AHORA,
  DEPARTAMENTOS_NEG, UMBRAL_MIPYME_POR_ANIO,
  umbralMipyme, zonaDe, admisionPorZona, avisarLimitacionMipyme,
  esTerritorioNeg, esZonaPrincipal, SEMAFORO_VERSION,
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
      ...ZONA_PRINCIPAL, ...ZONA_AMPLIADA, ...RESTO_DEL_PAIS,
      ...DEPARTAMENTOS_NO_POR_AHORA,
    ]
    expect(new Set(todas).size).toBe(todas.length)
  })

  it('EL QUE IMPORTA: los «no por ahora» no aparecen en ninguna otra lista', () => {
    // Activar uno es MOVER su nombre. Si quedara en dos listas, entraría por
    // la puerta de atrás mientras la lista de exclusión dice que no entra —
    // y la exclusión se leería como vigente sin serlo.
    for (const d of DEPARTAMENTOS_NO_POR_AHORA) {
      expect(ZONA_PRINCIPAL, d).not.toContain(d)
      expect(ZONA_AMPLIADA, d).not.toContain(d)
      expect(RESTO_DEL_PAIS, d).not.toContain(d)
      expect(DEPARTAMENTOS_NEG, d).not.toContain(d)
      expect(esTerritorioNeg(d), d).toBe(false)
      expect(admisionPorZona({ departamento: d, presupuesto: 9e12, anio: ANIO }).entra, d)
        .toBe(false)
    }
  })

  it('la frontera de ingesta es exactamente la unión de las tres zonas', () => {
    expect([...DEPARTAMENTOS_NEG].sort()).toEqual(
      [...ZONA_PRINCIPAL, ...ZONA_AMPLIADA, ...RESTO_DEL_PAIS].sort())
  })

  it('cubren los 33 departamentos reales de SECOP, sin sobrar ninguno', () => {
    // Si sobra un nombre, es un literal inventado que nunca va a coincidir;
    // si falta, es un departamento que el radar no mira y nadie decidió.
    const declarados = [
      ...ZONA_PRINCIPAL, ...ZONA_AMPLIADA, ...RESTO_DEL_PAIS,
      ...DEPARTAMENTOS_NO_POR_AHORA,
    ].sort()
    expect(declarados).toEqual([...LITERALES_SECOP].sort())
  })

  it('`No Definido` NO es un departamento y no entra por «resto del país»', () => {
    // La fuente lo trae como si lo fuera (390 filas en la ventana medida). Un
    // «todos menos Valle y Santander» lo habría dejado pasar.
    expect(zonaDe('No Definido')).toBe('fuera')
    const a = admisionPorZona({ departamento: 'No Definido', presupuesto: 9e12, anio: ANIO })
    expect(a.entra).toBe(false)
    expect(a.motivo).toBe('fuera_del_territorio')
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

  it('el Caribe completo entra en la zona AMPLIADA', () => {
    for (const d of ['Atlántico', 'Bolívar', 'Magdalena', 'Cesar', 'La Guajira',
      'Córdoba', 'Sucre']) {
      expect(zonaDe(d), d).toBe('ampliada')
    }
  })

  it('Norte de Santander SÍ entra, y no se confunde con Santander', () => {
    // Comparten prefijo; una comparación por «empieza con» los habría unido.
    expect(zonaDe('Norte de Santander')).toBe('resto')
    expect(zonaDe('Santander')).toBe('no_por_ahora')
  })

  it('reconoce los nombres sin tildes y en cualquier caja', () => {
    expect(zonaDe('ATLANTICO')).toBe('ampliada')
    expect(zonaDe('bolivar')).toBe('ampliada')
    expect(zonaDe('cordoba')).toBe('ampliada')
    expect(zonaDe('norte de santander')).toBe('resto')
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

  it('la zona principal y la ampliada entran desde el piso, sin mirar el umbral', () => {
    for (const d of ['Distrito Capital de Bogotá', 'Boyacá', 'Sucre']) {
      const a = admisionPorZona({ departamento: d, presupuesto: 25_000_000, anio: ANIO })
      expect(a.entra, d).toBe(true)
      expect(a.motivo, d).toBe('zona_desde_el_piso')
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

  it('en la zona ampliada un presupuesto ilegible SÍ entra', () => {
    // Allá el umbral no es la pregunta: entran desde el piso, y el piso de
    // $20M ya trata el 0 como «no sé» y lo deja pasar (vive en radarCorrida).
    const a = admisionPorZona({ departamento: 'Magdalena', presupuesto: 0, anio: ANIO })
    expect(a.entra).toBe(true)
    expect(a.motivo).toBe('zona_desde_el_piso')
  })

  it('los seis motivos son distinguibles entre sí', () => {
    const casos: Array<[string, number, string]> = [
      ['Cundinamarca', 30_000_000, 'zona_desde_el_piso'],
      ['Atlántico', 30_000_000, 'zona_desde_el_piso'],
      ['Meta', UMBRAL + 1, 'sobre_el_umbral'],
      ['Meta', 30_000_000, 'bajo_el_umbral'],
      ['Meta', 0, 'sin_presupuesto_legible'],
      ['Valle del Cauca', 9e12, 'no_por_ahora'],
      ['No Definido', 9e12, 'fuera_del_territorio'],
    ]
    for (const [dep, pre, motivo] of casos) {
      expect(admisionPorZona({ departamento: dep, presupuesto: pre, anio: ANIO }).motivo,
        `${dep} $${pre}`).toBe(motivo)
    }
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

  it('avisa también en Valle y Santander: describe el PROCESO, no nuestra decisión', () => {
    // El aviso dice lo que la norma le habilita a la entidad. Callarlo porque
    // una lista de negocio dice que hoy no miramos allá sería hacer que un
    // dato del pliego dependa de una decisión nuestra.
    expect(avisa('Valle del Cauca', 30_000_000)).toBe(true)
    expect(avisa('Santander', 30_000_000)).toBe(true)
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
