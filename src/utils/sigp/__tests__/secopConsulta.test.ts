/**
 * Constructor de la consulta de ingesta a SECOP II.
 *
 * Igual que el mapeo: NINGÚN test toca la red — el módulo es un constructor
 * puro y acá se rompe `fetch` a propósito para que siga siéndolo.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import {
  ENDPOINT_SECOP, DATASET_SECOP, FAMILIAS_RUP_NEG, DEPARTAMENTOS_INGESTA,
  MODALIDADES_INGESTA, LIMITE_PAGINA, LIMITE_IMPLICITO_PELIGROSO,
  DIAS_SOLAPE_DEFECTO, APP_TOKEN_OBLIGATORIO,
  literalSoql, clausulaIn, clausulaFamilias, clausulaFechas, whereIngesta,
  ORDEN_INGESTA, paramsIngesta, urlIngesta, paramsConteo, urlConteo,
  cabecerasConsulta, ventanaIngesta, paginasPara, verificarCosecha,
  EXPR_FECHA_VENTANA, MODO_INGESTA_DEFECTO, DEPARTAMENTOS_OBSERVADOS,
} from '../secopConsulta'
import { DEPARTAMENTOS_NEG } from '../semaforo'

let fetchOriginal: typeof globalThis.fetch
beforeAll(() => {
  fetchOriginal = globalThis.fetch
  globalThis.fetch = (() => {
    throw new Error('este módulo CONSTRUYE la consulta; no la hace')
  }) as unknown as typeof globalThis.fetch
})
afterAll(() => { globalThis.fetch = fetchOriginal })

describe('endpoint y vocabularios', () => {
  it('apunta al dataset p6dx-8zbt de datos.gov.co', () => {
    expect(DATASET_SECOP).toBe('p6dx-8zbt')
    expect(ENDPOINT_SECOP).toBe('https://www.datos.gov.co/resource/p6dx-8zbt.json')
  })

  it('las familias son las cuatro del RUP de NEG que entran por código', () => {
    expect(FAMILIAS_RUP_NEG).toEqual(['V1.7210', 'V1.7212', 'V1.7215', 'V1.8110'])
  })

  it('los departamentos llevan el texto EXACTO de SECOP, con tilde', () => {
    // La lista creció a 31 el 27-dic-2026 (Caribe + resto del país) y a 33 el
    // mismo día con A0, que trajo a Valle del Cauca y Santander: ya no están
    // excluidos, entran por encima del umbral como el resto del país. Son los
    // 33 literales de la fuente — la frontera geográfica quedó completa y la
    // selección la hacen ahora el umbral y el piso por zona, no el mapa.
    //
    // No se enumera entera acá: `zonasRadar.test.ts` ya la
    // compara contra los 33 literales medidos en la fuente, y duplicar la
    // lista sería tener dos sitios que decir lo mismo — justo lo que la nota
    // de «una sola fuente de verdad» de `secopConsulta.ts` vino a evitar.
    //
    // Lo que SÍ se fija acá es lo que esta consulta necesita: que los nombres
    // lleguen con la tilde puesta, porque viajan tal cual dentro de un
    // `in(...)` y uno mal escrito desaparece del radar sin un solo error.
    expect(DEPARTAMENTOS_INGESTA).toHaveLength(33)
    expect(DEPARTAMENTOS_INGESTA.slice(0, 4)).toEqual([
      'Distrito Capital de Bogotá', 'Cundinamarca', 'Boyacá', 'Antioquia',
    ])
    for (const d of ['Atlántico', 'Bolívar', 'Córdoba', 'Boyacá', 'Caquetá',
      'Chocó', 'Nariño', 'Quindío', 'Guainía', 'Vaupés',
      'San Andrés, Providencia y Santa Catalina']) {
      expect(DEPARTAMENTOS_INGESTA, d).toContain(d)
    }
    // Valle y Santander SÍ viajan desde A0 (antes eran los dos excluidos).
    expect(DEPARTAMENTOS_INGESTA).toContain('Valle del Cauca')
    expect(DEPARTAMENTOS_INGESTA).toContain('Santander')
    // Lo que NO viaja es el centinela: pedirlo traería 390 filas por ventana
    // que el clasificador tira igual — cuota y tiempo gastados en nada.
    expect(DEPARTAMENTOS_INGESTA).not.toContain('No Definido')
    expect(DEPARTAMENTOS_INGESTA).not.toContain('')
  })

  it('la consulta y el clasificador usan LA MISMA lista, no una copia', () => {
    // Era una copia literal, y una copia que nadie obliga a coincidir es una
    // trampa: si la consulta pide menos departamentos de los que el
    // clasificador acepta, esos procesos no llegan nunca y el radar se ve
    // vacío sin ningún error a la vista.
    expect(DEPARTAMENTOS_INGESTA).toBe(DEPARTAMENTOS_NEG)
  })

  it('las modalidades: las dos del brief, la variante sin tildes y el régimen especial CON OFERTAS', () => {
    expect(MODALIDADES_INGESTA).toContain('Mínima cuantía')
    expect(MODALIDADES_INGESTA).toContain('Selección Abreviada de Menor Cuantía')
    expect(MODALIDADES_INGESTA)
      .toContain('Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes')
    expect(MODALIDADES_INGESTA).toContain('Contratación régimen especial (con ofertas)')
    expect(MODALIDADES_INGESTA).toHaveLength(4)
  })

  it('CLAVE: el régimen especial COMPLETO queda afuera', () => {
    // Medido antes de agregar nada, y es lo que parte la decisión en dos:
    //   `Contratación régimen especial`              1.599 calificarían en 2026
    //   `Contratación régimen especial (con ofertas)`    67 calificarían
    // El completo es un 63 % más de cola de un golpe. «Con ofertas» son 0,3
    // por día hábil, y es el único de los dos con COMPETENCIA ABIERTA — por
    // eso produce listas de precalificados y por eso es ofertable. El otro es
    // contratación directa de régimen especial: no hay a qué presentarse.
    expect(MODALIDADES_INGESTA).not.toContain('Contratación régimen especial')
    // Y la cláusula que se manda a la API tampoco lo trae.
    const cl = clausulaIn('modalidad_de_contratacion', MODALIDADES_INGESTA)
    expect(cl).toContain("'Contratación régimen especial (con ofertas)'")
    expect(cl).not.toMatch(/'Contrataci\u00f3n r\u00e9gimen especial'/)
  })

  it('las otras modalidades que NO entran siguen afuera', () => {
    // Un recordatorio de lo que la frontera deja pasar, para que agrandarla
    // sea una decisión y no un descuido.
    for (const m of [
      'Contratación directa', 'Contratación Directa (con ofertas)',
      'Licitación pública', 'Concurso de méritos abierto',
      'Selección abreviada subasta inversa',
      'Solicitud de información a los Proveedores',
    ]) {
      expect(MODALIDADES_INGESTA, m).not.toContain(m)
    }
  })
})

describe('literales de SoQL', () => {
  it('encierra en comillas simples', () => {
    expect(literalSoql('Cundinamarca')).toBe("'Cundinamarca'")
  })

  it('DUPLICA la comilla simple — la única inyección posible acá', () => {
    expect(literalSoql("O'Higgins")).toBe("'O''Higgins'")
    expect(literalSoql("x' OR 1=1 --")).toBe("'x'' OR 1=1 --'")
  })

  it('clausulaIn arma la lista con todo escapado', () => {
    expect(clausulaIn('dep', ['a', "b'c"])).toBe("dep in('a','b''c')")
  })
})

describe('cláusulas del filtro', () => {
  it('familias: un starts_with por familia, en OR', () => {
    expect(clausulaFamilias()).toBe(
      "(starts_with(codigo_principal_de_categoria,'V1.7210')"
      + " OR starts_with(codigo_principal_de_categoria,'V1.7212')"
      + " OR starts_with(codigo_principal_de_categoria,'V1.7215')"
      + " OR starts_with(codigo_principal_de_categoria,'V1.8110'))",
    )
  })

  it('fechas: la ventana va sobre coalesce(publicación, recepción de ofertas)', () => {
    // 3.785 filas del territorio no tienen fecha de publicación; 2.859 sí
    // tienen recepción. Con el coalesce entran UNA vez en su ventana en vez de
    // entrar en todas las corridas por la vía del IS NULL (B.1b).
    expect(EXPR_FECHA_VENTANA).toBe('coalesce(fecha_de_publicacion_del, fecha_de_recepcion_de)')
    expect(clausulaFechas('2026-01-01', '2026-01-31')).toBe(
      "((fecha_de_publicacion_del >= '2026-01-01'"
      + " AND fecha_de_publicacion_del <= '2026-01-31')"
      + " OR (fecha_de_publicacion_del IS NULL AND fecha_de_recepcion_de >= '2026-01-01')"
      + ` OR ${EXPR_FECHA_VENTANA} IS NULL)`,
    )
  })

  it('fechas: las 926 sin NINGUNA fecha entran por el IS NULL, y se puede excluirlas', () => {
    expect(clausulaFechas('2026-01-01', null, false)).toBe(
      "((fecha_de_publicacion_del >= '2026-01-01')"
      + " OR (fecha_de_publicacion_del IS NULL AND fecha_de_recepcion_de >= '2026-01-01'))",
    )
    expect(clausulaFechas(null, null, false)).toBe(`${EXPR_FECHA_VENTANA} IS NOT NULL`)
    expect(clausulaFechas(null, null, true)).toBeNull()
  })

  it('NO usa fecha_de_ultima_publicaci: está vacía en las 3.785 sin publicación', () => {
    expect(EXPR_FECHA_VENTANA).not.toContain('ultima_publicaci')
    expect(whereIngesta({ desde: '2026-01-01' })).not.toContain('ultima_publicaci')
  })
})

describe('las DOS POBLACIONES: con fecha y sin fecha', () => {
  // La corrida automática excluye las sin fecha, y no por volumen: son un pozo
  // FIJO que entra entero en cualquier ventana (1.818 filas medidas contra la
  // API, idénticas a 4/14/21/45 días). Mezcladas, `MAX_PCT_SIN_FECHA` compara
  // un conjunto constante contra uno variable y nunca puede bajar del 10 %.
  const rango = { desde: '2026-10-28', hasta: '2026-11-11' }

  it('por defecto SÍ las trae: un `IS NULL` aparte de la ventana', () => {
    expect(whereIngesta(rango)).toContain(`${EXPR_FECHA_VENTANA} IS NULL`)
  })

  it('con `incluir_sin_fecha: false` NO hay `IS NULL`: solo lo que la ventana eligió', () => {
    const w = whereIngesta({ ...rango, incluir_sin_fecha: false })
    expect(w).not.toContain(`${EXPR_FECHA_VENTANA} IS NULL`)
    // Y la ventana sigue intacta: no se perdió el filtro de fechas de paso.
    expect(w).toContain("'2026-10-28'")
    expect(w).toContain("'2026-11-11'")
  })

  it('el resto del filtro no cambia: territorio y modalidades siguen iguales', () => {
    const con = whereIngesta(rango)
    const sin = whereIngesta({ ...rango, incluir_sin_fecha: false })
    const recorte = (w: string) => w.slice(0, w.indexOf('((fecha_de_publicacion_del'))
    expect(recorte(sin)).toBe(recorte(con))
  })
})

describe('un proceso sin fecha de publicación no se queda por fuera', () => {
  // La cláusula se EVALÚA contra filas: comprobar el texto no habría atrapado
  // el defecto, que era de significado y no de forma.
  const cumple = (
    clausula: string,
    fila: { fecha_de_publicacion_del: string | null; fecha_de_recepcion_de: string | null },
  ): boolean => {
    const js = clausula
      .replace(/coalesce\((\w+), (\w+)\)/g, '($1 ?? $2)')
      .replace(/(\([^()]*\?\?[^()]*\)|\w+) IS NULL/g, '($1 === null)')
      .replace(/ AND /g, ' && ')
      .replace(/ OR /g, ' || ')
    return new Function('fecha_de_publicacion_del', 'fecha_de_recepcion_de', `return ${js}`)(
      fila.fecha_de_publicacion_del, fila.fecha_de_recepcion_de,
    ) as boolean
  }
  // La ventana de la corrida del 27-dic.
  const ventana = clausulaFechas('2026-11-12', '2026-12-27', false)!
  const sinPublicar = (cierre: string) => ({
    fecha_de_publicacion_del: null, fecha_de_recepcion_de: cierre,
  })

  it('PN METUN SA MC 008 2026 (cierra 26-ene, sin publicación) entra', () => {
    expect(cumple(ventana, sinPublicar('2027-01-26T12:00:00.000'))).toBe(true)
  })

  it('PN ESSUM SA MC 017 2027 (cierra 27-ene, sin publicación) entra', () => {
    expect(cumple(ventana, sinPublicar('2027-01-27T17:00:00.000'))).toBe(true)
  })

  it('el que cerró antes de la ventana sigue fuera', () => {
    expect(cumple(ventana, sinPublicar('2026-10-01T00:00:00.000'))).toBe(false)
  })

  it('con publicación, manda la publicación y no el cierre', () => {
    const fila = (pub: string) => ({
      fecha_de_publicacion_del: pub, fecha_de_recepcion_de: '2027-01-26T12:00:00.000',
    })
    expect(cumple(ventana, fila('2026-12-01T00:00:00.000'))).toBe(true)
    expect(cumple(ventana, fila('2026-09-01T00:00:00.000'))).toBe(false)
  })
})

describe('whereIngesta', () => {
  it('el DEFECTO es modo RADAR: la familia sale de la consulta (B.1b)', () => {
    expect(MODO_INGESTA_DEFECTO).toBe('radar')
    const w = whereIngesta()
    // En octubre de 2026 el filtro por familia veía 21 procesos de 2.259: la
    // categoría UNSPC se asigna tarde, así que a nivel de API no se filtra.
    expect(w).not.toContain('codigo_principal_de_categoria')
    expect(w).toContain("departamento_entidad in('Distrito Capital de Bogotá','Cundinamarca'")
    expect(w).toContain("modalidad_de_contratacion in('Mínima cuantía'")
  })

  it('Antioquia y Boyacá llegan por la puerta principal, no como observados', () => {
    // Hasta el 3-dic-2026 los traía `DEPARTAMENTOS_OBSERVADOS` para contarlos
    // y el clasificador los descartaba. Ahora están en la lista de ingesta y
    // producen documento. La consulta pide los mismos cuatro departamentos.
    const w = whereIngesta()
    expect(w).toContain("'Antioquia'")
    expect(w).toContain("'Boyacá'")
    expect(DEPARTAMENTOS_OBSERVADOS).toEqual([])

    // `incluir_observados: false` ya no les quita nada: con la lista vacía es
    // un no-op. La bandera se queda para el próximo departamento que se quiera
    // mirar sin abrir, y este test fija que hoy no esconde los cuatro.
    const sin = whereIngesta({ incluir_observados: false })
    expect(sin).toContain("'Antioquia'")
    expect(sin).toContain("'Boyacá'")
    expect(sin).toContain("'Cundinamarca'")
  })

  it('modo histórico: con las familias en la consulta, para reprocesos', () => {
    const w = whereIngesta({ modo: 'historico' })
    expect(w).toContain('starts_with(codigo_principal_de_categoria,')
    expect(w).toContain('departamento_entidad in(')
    expect(w).toContain('modalidad_de_contratacion in(')
  })

  it('la marca incremental entra como rango sobre la fecha de publicación', () => {
    const w = whereIngesta({ desde: '2026-09-01', hasta: '2026-11-09' })
    expect(w).toContain("fecha_de_publicacion_del >= '2026-09-01'")
    expect(w).toContain("fecha_de_publicacion_del <= '2026-11-09'")
  })

  it('las cláusulas se unen con AND, nunca con OR suelto', () => {
    const w = whereIngesta({ desde: '2026-01-01', modo: 'historico' })
    expect(w.split(' AND ').length).toBeGreaterThanOrEqual(4)
    // En radar hay una cláusula menos (no va la familia), pero sigue siendo AND.
    expect(whereIngesta({ desde: '2026-01-01' }).split(' AND ').length).toBeGreaterThanOrEqual(3)
  })
})

describe('parámetros de página — las dos trampas de la cosecha', () => {
  it('$limit SIEMPRE presente: sin él la API devuelve 1.000 filas sin avisar', () => {
    expect(LIMITE_IMPLICITO_PELIGROSO).toBe(1000)
    const p = paramsIngesta()
    expect(p.get('$limit')).toBe(String(LIMITE_PAGINA))
    expect(p.has('$offset')).toBe(true)
  })

  it('$order SIEMPRE presente: paginar con $offset sin orden repite y salta filas', () => {
    expect(paramsIngesta().get('$order')).toBe(ORDEN_INGESTA)
    expect(ORDEN_INGESTA).toContain('id_del_proceso')
  })

  it('el límite se topa en 50.000 aunque pidan más', () => {
    expect(paramsIngesta({ limite: 999_999 }).get('$limit')).toBe('50000')
    expect(paramsIngesta({ limite: 500 }).get('$limit')).toBe('500')
  })

  it('el offset viaja tal cual para paginar', () => {
    expect(paramsIngesta({ offset: 100_000 }).get('$offset')).toBe('100000')
  })

  it('el conteo usa EL MISMO where que la cosecha', () => {
    const o = { desde: '2026-01-01', modo: 'radar' as const }
    expect(paramsConteo(o).get('$where')).toBe(paramsIngesta(o).get('$where'))
    expect(paramsConteo(o).get('$select')).toBe('count(1) as total')
  })
})

describe('codificación de la URL — la tilde que devolvía cero filas', () => {
  it('los acentos salen percent-encoded en UTF-8', () => {
    const u = urlIngesta()
    // 'á' = C3 A1 en UTF-8. Si saliera en Latin-1 (E1) el literal no coincide
    // con el dato y la consulta devuelve CERO FILAS SIN ERROR.
    expect(u).toContain('%C3%A1')
    expect(u).not.toMatch(/%E1/)
  })

  it('la URL se vuelve a leer idéntica: el where sobrevive el viaje', () => {
    const esperado = whereIngesta({ desde: '2026-10-01' })
    const u = new URL(urlIngesta({ desde: '2026-10-01' }))
    expect(u.searchParams.get('$where')).toBe(esperado)
    expect(u.origin + u.pathname).toBe(ENDPOINT_SECOP)
  })

  it('urlConteo apunta al mismo recurso', () => {
    expect(urlConteo().startsWith(ENDPOINT_SECOP + '?')).toBe(true)
  })
})

describe('app token', () => {
  it('no es obligatorio para funcionar — las mediciones se hicieron anónimas', () => {
    expect(APP_TOKEN_OBLIGATORIO).toBe(false)
    expect(cabecerasConsulta()).toEqual({ Accept: 'application/json' })
    expect(cabecerasConsulta(null)).not.toHaveProperty('X-App-Token')
    expect(cabecerasConsulta('   ')).not.toHaveProperty('X-App-Token')
  })

  it('cuando hay token va en la CABECERA, no en el query string', () => {
    const h = cabecerasConsulta('tok-abc123')
    expect(h['X-App-Token']).toBe('tok-abc123')
    // Socrata también acepta $$app_token en la URL; las URLs quedan en logs.
    expect(urlIngesta()).not.toContain('app_token')
    expect(urlIngesta()).not.toContain('tok-abc123')
  })
})

describe('ventana incremental con solape', () => {
  const ahora = new Date('2026-11-09T12:00:00.000Z')

  it('primera corrida (sin marca): barrido completo', () => {
    const v = ventanaIngesta(null, ahora)
    expect(v.primera_corrida).toBe(true)
    expect(v.desde).toBeNull()
    expect(v.hasta).toBe('2026-11-09')
  })

  it('CLAVE: no es `> marca` — retrocede el solape porque el dato se COMPLETA después', () => {
    const v = ventanaIngesta('2026-11-01', ahora)
    expect(v.primera_corrida).toBe(false)
    expect(v.solape_dias).toBe(DIAS_SOLAPE_DEFECTO)
    // 14 días antes del 1-nov = 18-oct. Con un `>` pelado, los procesos leídos
    // cuando todavía eran UNSPECIFIED nunca recibirían su categoría.
    expect(v.desde).toBe('2026-10-18')
    expect(v.desde! < '2026-11-01').toBe(true)
  })

  it('el solape es configurable y se reporta', () => {
    expect(ventanaIngesta('2026-11-01', ahora, 1).desde).toBe('2026-10-31')
    expect(ventanaIngesta('2026-11-01', ahora, 0).desde).toBe('2026-11-01')
    expect(ventanaIngesta('2026-11-01', ahora, 7).solape_dias).toBe(7)
  })

  it('marca CORRUPTA: barrido completo, no una ventana inventada', () => {
    for (const m of ['ayer', '2026-13-45', '']) {
      const v = ventanaIngesta(m, ahora)
      expect(v.primera_corrida, m).toBe(true)
      expect(v.desde, m).toBeNull()
    }
  })

  it('la ventana se puede pasar directo al where', () => {
    const v = ventanaIngesta('2026-11-01', ahora)
    const w = whereIngesta({ desde: v.desde, hasta: v.hasta })
    expect(w).toContain("fecha_de_publicacion_del >= '2026-10-18'")
    expect(w).toContain("fecha_de_publicacion_del <= '2026-11-09'")
  })
})

describe('paginación y verificación de la cosecha', () => {
  it('calcula las páginas contra el conteo de la API', () => {
    expect(paginasPara(0)).toBe(0)
    expect(paginasPara(1)).toBe(1)
    expect(paginasPara(50_000)).toBe(1)
    expect(paginasPara(50_001)).toBe(2)
    // El filtro completo medido: 29.354 filas → una página.
    expect(paginasPara(29_354)).toBe(1)
    expect(paginasPara(29_354, 1_000)).toBe(30)
  })

  it('«no falló» no es «funcionó»: una cosecha incompleta se detecta contando', () => {
    expect(verificarCosecha(3446, 3446)).toEqual({ completa: true, faltan: 0, senal: null })
    const corta = verificarCosecha(3446, 1000)
    expect(corta.completa).toBe(false)
    expect(corta.faltan).toBe(2446)
    expect(corta.senal).toMatch(/COSECHA INCOMPLETA/)
  })

  it('más filas que el conteo también es señal (paginación sin orden)', () => {
    const r = verificarCosecha(1000, 1200)
    expect(r.completa).toBe(false)
    expect(r.senal).toMatch(/MAYOR QUE EL CONTEO/)
  })
})
