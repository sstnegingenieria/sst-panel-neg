import { describe, it, expect } from 'vitest'
import { departamentoDeTexto, zonaDelProceso } from '../zonaTexto'
import { MUNICIPIOS_POR_DEPARTAMENTO, MUNICIPIOS_AMBIGUOS } from '../municipios'
import { zonaDe, bajoElPisoDeZona } from '../semaforo'

// ── DE DÓNDE SALE LA ZONA CUANDO EL DATO NO LA TRAE ─────────────────────
//
// El buscador público de SECOP no publica el departamento. Sin zona no hay
// piso, y sin piso la franja de $20 a $80 millones entera iba a «Por
// verificar». Esto lee el lugar del texto — la dirección de ejecución de la
// ficha primero, el municipio en el nombre de la entidad después.
//
// Lo que estos tests cuidan no es que acierte más: es que NO INVENTE. Un
// departamento equivocado aplica un piso equivocado y descarta en silencio
// un proceso que sí era — el único error del que nadie se entera.

describe('zona por texto · lo que resuelve', () => {
  it('el municipio al final del nombre de la entidad resuelve', () => {
    expect(zonaDelProceso({ entidad: 'ALCALDIA MUNICIPAL DE SOACHA' }))
      .toEqual({ departamento: 'Cundinamarca', fuente: 'municipio', ambiguo: false, origen: 'entidad' })
  })

  it('el nombre del departamento gana sobre el municipio', () => {
    // «ALCALDÍA DE TURBO - ANTIOQUIA» nombra las dos cosas y coinciden; lo que
    // importa es que la pasada de departamento corre primero.
    const r = departamentoDeTexto('GOBERNACION DEL VALLE DEL CAUCA')
    expect(r.departamento).toBe('Valle del Cauca')
    expect(r.fuente).toBe('departamento')
  })

  it('Bogotá se reconoce, con y sin el «D.C.»', () => {
    for (const t of ['Carrera 7 # 32-16, Bogotá D.C.', 'BOGOTA', 'bogota, colombia']) {
      expect(departamentoDeTexto(t).departamento).toBe('Distrito Capital de Bogotá')
    }
  })

  it('gana el nombre más largo: «Hato Corozal» no es «Hato»', () => {
    // Sin esta regla una sola dirección nombraría dos departamentos y la
    // función se declararía ambigua justo cuando el texto era clarísimo.
    expect(departamentoDeTexto('HATO COROZAL').departamento).toBe('Casanare')
  })

  it('sin tildes, con tildes y en minúsculas da lo mismo', () => {
    expect(departamentoDeTexto('alcaldía de chía').departamento).toBe('Cundinamarca')
    expect(departamentoDeTexto('ALCALDIA DE CHIA').departamento).toBe('Cundinamarca')
  })
})

describe('zona por texto · lo que NO resuelve, a propósito', () => {
  it('un municipio que existe en varios departamentos no alcanza, y lo dice', () => {
    // Albania es de Caquetá, de La Guajira y de Santander.
    const r = zonaDelProceso({ entidad: 'ALCALDIA DE ALBANIA' })
    expect(r.departamento).toBeNull()
    expect(r.ambiguo).toBe(true)
  })

  it('dos departamentos distintos en el mismo texto tampoco', () => {
    // «ALCALDÍA DE CALDAS, ANTIOQUIA»: un municipio de Antioquia con nombre de
    // departamento. Desempatarlo sería adivinar.
    const r = departamentoDeTexto('ALCALDIA DE CALDAS, ANTIOQUIA')
    expect(r.departamento).toBeNull()
    expect(r.ambiguo).toBe(true)
  })

  it('una entidad del orden nacional no dice dónde queda nada', () => {
    const r = zonaDelProceso({
      entidad: 'FONDO ROTATORIO DE LA REGISTRADURIA NACIONAL DEL ESTADO CIVIL',
    })
    expect(r.departamento).toBeNull()
    expect(r.ambiguo).toBe(false) // no es «no alcanza»: es «no dice»
  })

  it('un hospital NO dice dónde queda, aunque termine en un municipio', () => {
    // «E.S.E. HOSPITAL SAN VICENTE DE PAÚL» no queda en San Vicente,
    // Antioquia, y «HOSPITAL SAN RAFAEL DE EL ESPINAL» sí queda en El Espinal
    // — pero el nombre no permite distinguirlos, así que ninguno resuelve. La
    // medición contra 10.178 entidades reales fue la que obligó a esto: leer
    // cualquier nombre acertaba el 79 %, que para algo que descarta en
    // silencio no alcanza. Para estos están las fichas.
    for (const e of [
      'E.S.E. HOSPITAL SAN VICENTE DE PAUL',
      'E.S.E. HOSPITAL SAN RAFAEL DE EL ESPINAL',
      'AEROPUERTO INTERNACIONAL SANTA ANA',
      'AGENCIA ESPACIAL DE COLOMBIA',
    ]) expect(zonaDelProceso({ entidad: e }).departamento, e).toBeNull()
  })

  it('una alcaldía SÍ, porque una alcaldía lleva su municipio en el nombre', () => {
    for (const [e, dep] of [
      ['ALCALDIA MUNICIPAL DE SOACHA', 'Cundinamarca'],
      ['MUNICIPIO DE TURBO', 'Antioquia'],
      ['CONCEJO MUNICIPAL DE CAJICA', 'Cundinamarca'],
      ['PERSONERIA MUNICIPAL DE CHIA', 'Cundinamarca'],
      ['GOBERNACION DE ANTIOQUIA', 'Antioquia'],
    ]) expect(zonaDelProceso({ entidad: e }).departamento, e).toBe(dep)
  })

  it('«MUNICIPIO DE BOLÍVAR» es un pueblo, no la costa: no resuelve', () => {
    // Bolívar, Sucre, Nariño, Caldas, Córdoba y Santander son departamentos Y
    // pueblos. Con cabeza municipal, tratarlos como departamento cambiaba el
    // piso de $0 a $80 millones — eran los 6 últimos errores de la medición.
    for (const e of ['MUNICIPIO DE BOLIVAR', 'ALCALDIA MUNICIPAL DE BOLIVAR',
      'CONCEJO MUNICIPAL DE CALDAS', 'MUNICIPIO DE SUCRE', 'MUNICIPIO DE NARIÑO']) {
      expect(zonaDelProceso({ entidad: e }).departamento, e).toBeNull()
    }
    // …pero la gobernación sí: ahí el departamento es lo que se nombra.
    expect(zonaDelProceso({ entidad: 'GOBERNACION DE BOLIVAR' }).departamento)
      .toBe('Bolívar')
  })

  it('las alcaldías LOCALES de Bogotá no quedan donde dice su nombre', () => {
    // Ciudad Bolívar, San Cristóbal, Antonio Nariño: localidades de Bogotá con
    // nombre de municipio de otro lado.
    for (const e of ['ALCALDIA LOCAL DE CIUDAD BOLIVAR',
      'ALCALDIA LOCAL DE SAN CRISTOBAL', 'FONDO DE DESARROLLO LOCAL DE SUBA']) {
      expect(zonaDelProceso({ entidad: e }).departamento, e).toBeNull()
    }
  })

  it('en una dirección de ejecución el lugar puede ir en cualquier parte', () => {
    // Una dirección es locativa de principio a fin; el nombre de una entidad no.
    expect(departamentoDeTexto('Calle 50 # 10-20, Medellín, Antioquia').departamento)
      .toBe('Antioquia')
    expect(departamentoDeTexto('Vereda El Salitre, Chía, entrada 3').departamento)
      .toBe('Cundinamarca')
  })

  it('«Colombia» al final de una dirección es el país, no el pueblo del Huila', () => {
    // La coletilla más común de una dirección colombiana. Sin la excepción,
    // ensuciaría la lectura de todas.
    expect(departamentoDeTexto('Calle 93 # 11-30, Bogotá, Colombia').departamento)
      .toBe('Distrito Capital de Bogotá')
  })

  it('…pero si Colombia es lo ÚNICO que nombra, sí es el municipio', () => {
    expect(departamentoDeTexto('ALCALDIA DE COLOMBIA').departamento).toBe('Huila')
  })

  it('texto vacío, nulo o sin lugares devuelve «no sé»', () => {
    for (const t of [null, undefined, '', '   ', 'MANTENIMIENTO GENERAL']) {
      expect(departamentoDeTexto(t)).toEqual(
        { departamento: null, fuente: null, ambiguo: false })
    }
  })
})

describe('zona por texto · el orden de las fuentes', () => {
  it('el objeto manda sobre la entidad, y la entidad sobre la ficha', () => {
    // La dirección de la ficha suele ser la sede de la entidad.
    const base = {
      direccion_ejecucion: 'Calle 1, Medellín', entidad: 'ALCALDIA DE SOACHA',
    }
    expect(zonaDelProceso(base))
      .toEqual({ departamento: 'Cundinamarca', fuente: 'municipio', ambiguo: false, origen: 'entidad' })
    expect(zonaDelProceso({
      ...base, objeto: 'OBRAS EN LA SEDE DEL MUNICIPIO DE TURBO',
    })).toMatchObject({ departamento: 'Antioquia', origen: 'objeto' })
    expect(zonaDelProceso({ direccion_ejecucion: 'Calle 1, Medellín', entidad: 'UNIVERSIDAD X' }))
      .toMatchObject({ departamento: 'Antioquia', origen: 'ficha' })
  })

  // Los cuatro que pasaron como «nuevos» en la primera lectura real.
  it.each([
    ['MUNICIPIO DE LA MERCED CALDAS', '', 'Caldas'],
    ['E.S.E. HOSPITAL SAN ROQUE', 'MANTENIMIENTO DE LA SEDE EN EL DEPARTAMENTO DEL CHOCO', 'Chocó'],
    ['EMPRESA DE ENERGIA DE PEREIRA S.A. E.S.P.', '', 'Risaralda'],
    ['Gobernación Norte de Santander*', '', 'Norte de Santander'],
  ])('%s: se sabe dónde es', (entidad, objeto, dep) => {
    expect(zonaDelProceso({ entidad, objeto }).departamento).toBe(dep)
  })

  it.each([
    'MANTENIMIENTO DE LA SEDE DE LA AVENIDA BOYACA',
    'ADECUACION DEL COLEGIO FRANCISCO DE PAULA SANTANDER',
    'CONSTRUCCION DE CUBIERTA CONTRATO MARCO PARA LA META DEL PLAN',
    'MEJORAMIENTO DE LA IE SIMON BOLIVAR SEDE LA ESPERANZA',
  ])('no inventa un lugar: %s', objeto => {
    expect(zonaDelProceso({ entidad: 'UNIVERSIDAD X', objeto }).departamento).toBeNull()
  })

  it('sin ficha se cae a la entidad', () => {
    expect(zonaDelProceso({ direccion_ejecucion: null, entidad: 'MUNICIPIO DE TURBO' })
      .origen).toBe('entidad')
  })

  it('si ninguna resuelve pero alguna nombró algo, queda la ambigüedad', () => {
    const r = zonaDelProceso({
      direccion_ejecucion: 'Calle 5, Albania',
      entidad: 'ENTIDAD SIN LUGAR',
    })
    expect(r.departamento).toBeNull()
    expect(r.ambiguo).toBe(true)
    expect(r.origen).toBeNull()
  })
})

describe('zona por texto · la tabla de municipios', () => {
  it('ningún municipio ambiguo se coló a la tabla de los únicos', () => {
    // La garantía estructural: si al regenerar la tabla se cuela un nombre
    // repetido, este test lo atrapa antes que una zona inventada.
    const ambiguos = new Set(MUNICIPIOS_AMBIGUOS)
    const vistos = new Map<string, string>()
    for (const [dep, muns] of Object.entries(MUNICIPIOS_POR_DEPARTAMENTO)) {
      for (const m of muns) {
        expect(ambiguos.has(m), `${m} está en la tabla y en los ambiguos`).toBe(false)
        expect(vistos.has(m), `${m} aparece en ${vistos.get(m)} y en ${dep}`).toBe(false)
        vistos.set(m, dep)
      }
    }
  })

  it('ningún nombre choca con otro igual salvo el artículo', () => {
    // «El Peñol» (Nariño) y «Peñol» (Antioquia); «La Victoria» (Valle, Boyacá)
    // y «Victoria» (Caldas). Quien escribe «ALCALDÍA DE EL PEÑOL» no está
    // eligiendo entre los dos: el artículo no desempata.
    const sinArticulo = (m: string) => m.replace(/^(EL|LA|LOS|LAS) /, '')
    const porClave = new Map<string, string>()
    for (const [dep, muns] of Object.entries(MUNICIPIOS_POR_DEPARTAMENTO)) {
      for (const m of muns) {
        const k = sinArticulo(m)
        const previo = porClave.get(k)
        expect(previo === undefined || previo === dep,
          `${k}: ${previo} vs ${dep}`).toBe(true)
        porClave.set(k, dep)
      }
    }
  })

  it('todos los departamentos de la tabla tienen zona conocida', () => {
    // Un departamento que `zonaDe` no reconozca daría piso 0 — es decir,
    // nunca descartaría nada, que es un error silencioso del otro lado.
    for (const dep of Object.keys(MUNICIPIOS_POR_DEPARTAMENTO)) {
      expect(zonaDe(dep), dep).not.toBe('fuera')
    }
  })

  it('los municipios están en MAYÚSCULAS y sin tildes, como los busca el lector', () => {
    for (const muns of Object.values(MUNICIPIOS_POR_DEPARTAMENTO)) {
      for (const m of muns) expect(m).toBe(m.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').toUpperCase())
    }
  })
})

describe('zona por texto · el piso que termina aplicándose', () => {
  it('los mismos $30M: entran en Chía, no en Turbo', () => {
    // El caso que da sentido a todo esto. La zona no es un adorno: decide.
    const chia = zonaDelProceso({ entidad: 'ALCALDIA DE CHIA' }).departamento as string
    const turbo = zonaDelProceso({ entidad: 'MUNICIPIO DE TURBO' }).departamento as string
    expect(bajoElPisoDeZona(chia, 30_000_000)).toBe(false)
    expect(bajoElPisoDeZona(turbo, 30_000_000)).toBe(true)
  })
})
