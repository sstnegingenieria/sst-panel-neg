import { describe, it, expect } from 'vitest'
import {
  calcularSemaforo, probabilidadSorteo, esTerritorioNeg, esZonaPrincipal,
  SEMAFORO_VERSION, DEPARTAMENTOS_NEG, ZONA_PRINCIPAL,
  type EntradaSemaforo,
} from '../semaforo'
import { MODALIDADES_LICITACION } from '../../../types/sigp/licitacion'

/** Mínima cuantía limpia en Bogotá — el caso base sobre el que se varía. */
const base = (extra?: Partial<EntradaSemaforo>): EntradaSemaforo => ({
  modalidad: 'minima_cuantia',
  tiene_sorteo: false,
  limitacion_mipyme: false,
  departamento: 'Distrito Capital de Bogotá',
  requiere_lectura: false,
  manifestacion_sin_confirmar: false,
  ...extra,
})

describe('calcularSemaforo — verde', () => {
  it('mínima cuantía sin ninguna bandera es VERDE sin motivos', () => {
    const r = calcularSemaforo(base())
    expect(r.semaforo).toBe('verde')
    expect(r.motivos).toEqual([])
    expect(r.version).toBe(SEMAFORO_VERSION)
  })

  it('sella la versión del criterio en cada cálculo', () => {
    // v1.2 desde el 4-dic-2026. El literal va escrito a mano a propósito: si
    // alguien mueve `SEMAFORO_VERSION`, esta prueba cae y lo obliga a decir
    // qué cambió de criterio (invariante 5). Comparar contra la constante
    // haría que el test se moviera solo, que es justo lo que no debe pasar.
    expect(calcularSemaforo(base()).version).toBe('v1.2')
    expect(calcularSemaforo(base({ modalidad: 'otra' })).version).toBe('v1.2')
  })
})

describe('calcularSemaforo — rojo por modalidad', () => {
  it('v1.1: la menor cuantía es AMARILLA, no roja', () => {
    // El cambio del bloque. Tres razones medidas, ninguna la competencia:
    // el cupo ya protege (dentro no se mueve: 5 y 5), la regla frenaba 30 de
    // las 39 de la bandeja cuando el cupo ya limita, y los tres contratos más
    // grandes de la historia de NEG fueron menores cuantías.
    const r = calcularSemaforo(base({ modalidad: 'menor_cuantia' }))
    expect(r.semaforo).toBe('amarillo')
    expect(r.motivos).toEqual(['MENOR_CUANTIA'])
  })

  it('las banderas del proceso se ACUMULAN sobre la menor cuantía', () => {
    // Antes ni se evaluaban: el rojo cortaba seco. Ahora la lista de
    // verificación se arma con lo que el proceso realmente tiene.
    const r = calcularSemaforo(base({ modalidad: 'menor_cuantia', tiene_sorteo: true }))
    expect(r.semaforo).toBe('amarillo')
    expect(r.motivos).toEqual(['MENOR_CUANTIA', 'SORTEO'])
  })

  it('las DEMÁS modalidades siguen rojas: el cambio es solo la menor', () => {
    for (const m of MODALIDADES_LICITACION) {
      const r = calcularSemaforo(base({ modalidad: m }))
      if (m === 'minima_cuantia') {
        expect(r.semaforo, m).toBe('verde')
      } else if (m === 'menor_cuantia') {
        expect(r.semaforo, m).toBe('amarillo')
        expect(r.motivos, m).toEqual(['MENOR_CUANTIA'])
      } else {
        expect(r.semaforo, m).toBe('rojo')
        expect(r.motivos, m).toEqual(['MODALIDAD_SIN_HISTORIAL'])
      }
    }
  })

  it('EL AMARILLO NUNCA BLOQUEA: ni la menor cuantía ni ninguna otra', () => {
    // La consecuencia que hace seguro el cambio. Pasar de rojo a amarillo no
    // descarta nada: solo deja pasar más, y el cupo decide cuánto.
    const r = calcularSemaforo(base({ modalidad: 'menor_cuantia' }))
    expect(r.semaforo).not.toBe('rojo')
  })

  it('el rojo CORTA SECO: no acumula motivos amarillos encima', () => {
    const r = calcularSemaforo(base({
      modalidad: 'licitacion_publica',
      tiene_sorteo: true,
      limitacion_mipyme: true,
      departamento: 'Antioquia',
      requiere_lectura: true,
    }))
    expect(r.semaforo).toBe('rojo')
    expect(r.motivos).toEqual(['MODALIDAD_SIN_HISTORIAL'])
  })
})

describe('calcularSemaforo — amarillo', () => {
  it('mínima cuantía con sorteo es AMARILLO por SORTEO', () => {
    const r = calcularSemaforo(base({ tiene_sorteo: true }))
    expect(r.semaforo).toBe('amarillo')
    expect(r.motivos).toEqual(['SORTEO'])
  })

  it('mínima cuantía que requiere lectura es AMARILLO por REQUIERE_LECTURA', () => {
    const r = calcularSemaforo(base({ requiere_lectura: true }))
    expect(r.semaforo).toBe('amarillo')
    expect(r.motivos).toEqual(['REQUIERE_LECTURA'])
  })

  it('acumula banderas en orden fijo: SORTEO, LIMITACION_MIPYME, REQUIERE_LECTURA', () => {
    const r = calcularSemaforo(base({
      tiene_sorteo: true,
      limitacion_mipyme: true,
      departamento: 'Antioquia',
      requiere_lectura: true,
    }))
    expect(r.semaforo).toBe('amarillo')
    expect(r.motivos).toEqual(['SORTEO', 'LIMITACION_MIPYME', 'REQUIERE_LECTURA'])
  })
})

describe('limitación MiPyme — solo pesa FUERA del territorio de NEG', () => {
  it('MiPyme en Bogotá NO aplica: sigue VERDE', () => {
    const r = calcularSemaforo(base({
      limitacion_mipyme: true,
      departamento: 'Distrito Capital de Bogotá',
    }))
    expect(r.semaforo).toBe('verde')
    expect(r.motivos).toEqual([])
  })

  it('MiPyme en Cundinamarca tampoco aplica', () => {
    const r = calcularSemaforo(base({
      limitacion_mipyme: true,
      departamento: 'Cundinamarca',
    }))
    expect(r.semaforo).toBe('verde')
  })

  it('MiPyme en Antioquia SÍ aplica: AMARILLO con LIMITACION_MIPYME', () => {
    const r = calcularSemaforo(base({
      limitacion_mipyme: true,
      departamento: 'Antioquia',
    }))
    expect(r.semaforo).toBe('amarillo')
    expect(r.motivos).toEqual(['LIMITACION_MIPYME'])
  })

  it('sin limitación MiPyme, el departamento es irrelevante', () => {
    expect(calcularSemaforo(base({ departamento: 'Antioquia' })).semaforo).toBe('verde')
    expect(calcularSemaforo(base({ departamento: 'Amazonas' })).semaforo).toBe('verde')
  })
})

describe('esTerritorioNeg — tolerante a cómo escriba SECOP', () => {
  it('reconoce los dos departamentos declarados', () => {
    for (const d of DEPARTAMENTOS_NEG) expect(esTerritorioNeg(d)).toBe(true)
  })

  it('ignora tildes, mayúsculas y espacios de sobra', () => {
    expect(esTerritorioNeg('  DISTRITO CAPITAL DE BOGOTA  ')).toBe(true)
    expect(esTerritorioNeg('distrito capital de bogotá')).toBe(true)
    expect(esTerritorioNeg('CUNDINAMARCA')).toBe(true)
  })

  it('Boyacá y Antioquia SÍ son territorio del radar desde el 4-dic-2026', () => {
    expect(esTerritorioNeg('Boyacá')).toBe(true)
    expect(esTerritorioNeg('Antioquia')).toBe(true)
    // Y con la tilde perdida, que es como SECOP a veces lo escribe.
    expect(esTerritorioNeg('BOYACA')).toBe(true)
  })

  it('lo único afuera es lo que no es un departamento', () => {
    // Tres mudanzas en tres semanas: Atlántico salió de acá el 27-dic-2026
    // con el Caribe completo, y Valle del Cauca y Santander el mismo día con
    // A0 (pasaron al resto del país). **Ya no queda ningún departamento REAL
    // fuera de la frontera**: los 33 de la fuente están en alguna zona, y lo
    // que decide es el umbral y el piso, no el mapa.
    //
    // Por eso este test ya no nombra departamentos: cualquiera que nombrara
    // volvería a mudarse. Lo que fija es lo que no se puede mudar — un
    // centinela y un nombre que no existe.
    expect(esTerritorioNeg('Valle del Cauca'), 'entró con A0').toBe(true)
    expect(esTerritorioNeg('Santander'), 'entró con A0').toBe(true)
    expect(esTerritorioNeg('')).toBe(false)
    expect(esTerritorioNeg('No Definido')).toBe(false)   // no es un departamento
    expect(esTerritorioNeg('Departamento del Sol')).toBe(false)
  })

  it('los del Caribe y el resto del país SÍ están en la frontera', () => {
    // El contraste de la ampliación: lo único que cambió es la lista.
    for (const d of ['Atlántico', 'Bolívar', 'Magdalena', 'Cesar', 'La Guajira',
      'Córdoba', 'Sucre', 'Norte de Santander', 'Meta', 'Vaupés']) {
      expect(esTerritorioNeg(d), d).toBe(true)
    }
  })
})

describe('esZonaPrincipal — NEG está domiciliada en Bogotá', () => {
  it('la zona principal son Bogotá y Cundinamarca, y nada más', () => {
    expect(esZonaPrincipal('Distrito Capital de Bogotá')).toBe(true)
    expect(esZonaPrincipal('Cundinamarca')).toBe(true)
    expect(esZonaPrincipal('Boyacá')).toBe(false)
    expect(esZonaPrincipal('Antioquia')).toBe(false)
  })

  it('es un subconjunto estricto de la frontera del radar', () => {
    // Lo que importa del par: todo lo principal es territorio, pero no todo
    // el territorio es principal. Si alguien iguala las dos listas, cae acá.
    for (const d of ZONA_PRINCIPAL) expect(esTerritorioNeg(d)).toBe(true)
    expect(ZONA_PRINCIPAL.length).toBeLessThan(DEPARTAMENTOS_NEG.length)
  })

  it('tolera las tildes igual que esTerritorioNeg', () => {
    expect(esZonaPrincipal('distrito capital de bogota')).toBe(true)
    expect(esZonaPrincipal('  Cundinamarca  ')).toBe(true)
  })

  it('AMPLIAR EL RADAR NO APAGÓ EL AMARILLO DE MIPYME (aprobado en v1.2)', () => {
    // La razón de que `ZONA_PRINCIPAL` exista. Con la condición cableada a
    // `esTerritorioNeg`, este caso habría salido VERDE al entrar Boyacá al
    // radar: una limitación territorial en Tunja deja a NEG afuera, no a
    // favor. Si alguien vuelve a cablearlo a `esTerritorioNeg`, cae acá.
    //
    // En el PR #310 esto se conservó para NO cambiar criterio por efecto
    // colateral, cuando todavía no existía ni un documento de Boyacá. El
    // 4-dic-2026 se decidió que el amarillo SÍ debe levantarse allá, y eso es
    // parte de lo que declara la v1.2.
    const r = calcularSemaforo({
      modalidad: 'minima_cuantia', tiene_sorteo: false,
      limitacion_mipyme: true, departamento: 'Boyacá', requiere_lectura: false,
      manifestacion_sin_confirmar: false,
    })
    expect(r.semaforo).toBe('amarillo')
    expect(r.motivos).toContain('LIMITACION_MIPYME')
    // La versión SÍ subió, y es lo correcto: en el #310 este amarillo no
    // cambiaba ningún resultado porque no existía un solo documento de
    // Boyacá; ahora el radar los trae, así que el mismo código produce un
    // veredicto donde antes no producía ninguno. Eso es criterio nuevo y se
    // declara (invariante 5).
    expect(r.version).toBe('v1.2')
  })
})

describe('REGRESIÓN — sin filtro por banda de presupuesto', () => {
  /**
   * La adjudicación real de 2025 por $6.011.508. Una banda de monto mínimo
   * la habría descartado y NEG habría perdido una de sus tres adjudicaciones.
   * Si alguien reintroduce el filtro de presupuesto, este test cae.
   */
  it('una mínima cuantía de $6.011.508 da VERDE', () => {
    const r = calcularSemaforo(base())
    expect(r.semaforo).toBe('verde')
    expect(r.motivos).toEqual([])
  })

  it('el presupuesto NO es una entrada del motor: agregarlo no cambia nada', () => {
    const limpio = calcularSemaforo(base())
    // Se cuela el campo a propósito: si algún día el motor lo consultara,
    // estos dos resultados dejarían de ser iguales.
    const conPresupuesto = calcularSemaforo({
      ...base(), presupuesto_oficial: 6_011_508,
    } as EntradaSemaforo)
    expect(conPresupuesto).toEqual(limpio)

    const conPresupuestoAlto = calcularSemaforo({
      ...base(), presupuesto_oficial: 900_000_000,
    } as EntradaSemaforo)
    expect(conPresupuestoAlto).toEqual(limpio)
  })

  it('ningún motivo del vocabulario alude a presupuesto', () => {
    const todos = [
      calcularSemaforo(base()),
      calcularSemaforo(base({ tiene_sorteo: true })),
      calcularSemaforo(base({ modalidad: 'seleccion_abreviada' })),
    ].flatMap(r => r.motivos)
    expect(todos.some(m => /PRESUPUESTO|CUANTIA|MONTO|VALOR/i.test(m))).toBe(false)
  })
})

describe('probabilidadSorteo', () => {
  it('22 manifestaciones dan ~0,4545', () => {
    expect(probabilidadSorteo(22)).toBeCloseTo(0.4545, 4)
  })

  it('con 10 o menos entran todos: techo en 1', () => {
    expect(probabilidadSorteo(5)).toBe(1)
    expect(probabilidadSorteo(10)).toBe(1)
    expect(probabilidadSorteo(1)).toBe(1)
  })

  it('null cuando no hay dato', () => {
    expect(probabilidadSorteo(null)).toBeNull()
  })

  it('null cuando el dato no tiene sentido (0 o negativo)', () => {
    expect(probabilidadSorteo(0)).toBeNull()
    expect(probabilidadSorteo(-3)).toBeNull()
  })

  it('es monótona decreciente: más manifestantes, menos probabilidad', () => {
    const p20 = probabilidadSorteo(20)!
    const p40 = probabilidadSorteo(40)!
    const p80 = probabilidadSorteo(80)!
    expect(p20).toBeGreaterThan(p40)
    expect(p40).toBeGreaterThan(p80)
  })
})

describe('pureza del motor', () => {
  it('mismas entradas, mismo resultado', () => {
    const e = base({ tiene_sorteo: true, requiere_lectura: true })
    expect(calcularSemaforo(e)).toEqual(calcularSemaforo(e))
  })

  it('no muta la entrada', () => {
    const e = base({ tiene_sorteo: true })
    const copia = { ...e }
    calcularSemaforo(e)
    expect(e).toEqual(copia)
  })
})
