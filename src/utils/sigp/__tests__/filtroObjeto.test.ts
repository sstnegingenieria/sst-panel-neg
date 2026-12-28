/**
 * EL FILTRO POR OBJETO
 *
 * Lo que se fija aquí no son las palabras de hoy —esas cambian con el área
 * comercial— sino las DECISIONES que sostienen el filtro y que un cambio
 * descuidado rompería en silencio:
 *
 *  · «mantenimiento de ascensores» sale y «adecuación del edificio, incluye
 *    ascensor» entra. Es el caso que motivó todo el diseño.
 *  · Interventoría NUNCA se excluye, ni siquiera cuando vigila una obra de
 *    una familia ajena.
 *  · Andenes entra, y `VIA` a secas no es término de nadie.
 *  · Planta eléctrica no es planta de tratamiento.
 *  · La comparación es por frontera de palabra: `ASEO` no casa en `PASEO`.
 *  · Un objeto ilegible va a «por verificar», no a «fuera».
 */

import { describe, it, expect } from 'vitest'
import {
  avisoPorObjeto,
  FAMILIAS_AJENAS, ANCLAS_NEG, CONECTORES_SUBORDINANTES,
  CLAVES_FAMILIAS_AJENAS, leerObjeto, objetoIlegible, esSoloUnaCompra,
} from '../filtroObjeto'
import { normalizarObjeto } from '../../../types/sigp/vocabularioNeg'

describe('filtro por objeto · el caso que motivó el diseño', () => {
  it('«mantenimiento de ascensores» SALE', () => {
    const r = leerObjeto('MANTENIMIENTO PREVENTIVO Y CORRECTIVO DE ASCENSORES')
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('ascensores')
    expect(r.motivo).toContain('ascensores')
  })

  it('«adecuación del edificio, incluye ascensor» ENTRA', () => {
    const r = leerObjeto(
      'ADECUACION Y MANTENIMIENTO DEL EDIFICIO ADMINISTRATIVO, INCLUYE ASCENSOR',
    )
    expect(r.veredicto).toBe('adentro')
    // Se deja constancia de qué familia se vio, aunque no haya excluido:
    // es la diferencia entre «no apareció» y «apareció de paso».
    expect(r.familia).toBe('ascensores')
  })

  it('el ancla ANTES de la familia basta, sin conector de por medio', () => {
    const r = leerObjeto('MANTENIMIENTO DE LA SEDE PRINCIPAL Y DE SU ASCENSOR')
    expect(r.veredicto).toBe('adentro')
  })

  it('una EDIFICACIÓN después de la familia es el lugar, no el trabajo: SALE', () => {
    // La primera medición dejaba esto en «por verificar» y el relevo lo
    // corrigió el 27-dic-2026: «ascensores DE LAS SEDES» es un servicio de
    // ascensores. La sede dice dónde están, no qué se hace.
    const r = leerObjeto('MANTENIMIENTO DE ASCENSORES DE LA SEDE NORTE')
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('ascensores')
  })

  it('un ancla de OBRA después de la familia sí deja la duda viva', () => {
    // La torre de control de un aeropuerto no es «el lugar del ascensor»:
    // es una estructura que NEG interviene. Acá alguien tiene que leer.
    const r = leerObjeto(
      'REALIZAR LAS OBRAS PARA LA ADECUACION ASCENSOR EN TORRE DE CONTROL DEL AEROPUERTO',
    )
    expect(r.veredicto).toBe('por_verificar')
    expect(r.familia).toBe('ascensores')
    expect(r.motivo).toContain('leer el alcance')
  })

  it('con edificación Y ancla de obra después, manda la edificación: SALE', () => {
    // «Torre B de la sede principal» es un ala del edificio, no una torre de
    // telecomunicaciones: lo que explica por qué se nombra es la sede.
    const r = leerObjeto(
      'REVISION ANUAL PARA LA CERTIFICACION DE LOS ASCENSORES, UBICADOS EN LA '
      + 'TORRE B DE LA SEDE PRINCIPAL Y TORRE C',
    )
    expect(r.veredicto).toBe('fuera_por_objeto')
  })

  it('`INSTALACION` en singular dejó de ser ancla', () => {
    // «Instalación de redes de acueducto» es acueducto. Con esa palabra como
    // ancla entraban obras que no son de NEG.
    const r = leerObjeto(
      'OBRAS PARA LA OPTIMIZACION E INSTALACION DE NUEVAS REDES HIDRAULICAS Y '
      + 'DEMAS OBRAS COMPLEMENTARIAS DEL SISTEMA DE ACUEDUCTO DEL CORREGIMIENTO',
    )
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('acueducto')
  })

  it('el conector no rescata si lo de ANTES no era nuestro', () => {
    // «Suministro de asfalto …, incluido el acompañamiento técnico … de la
    // malla vial»: el conector está, pero el trabajo principal es el asfalto.
    const r = leerObjeto(
      'SUMINISTRO DE EMULSION ASFALTICA, INCLUIDO EL ACOMPAÑAMIENTO TECNICO '
      + 'PARA EL MANTENIMIENTO DE LA MALLA VIAL DE LA LOCALIDAD',
    )
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('vias')
  })

  it('«TORRE B» sin sede al lado también es un ala de edificio: SALE', () => {
    const r = leerObjeto(
      'ADQUISICION E INSTALACION DE LOS ASCENSORES DE LA TORRE B Y DE UNA PLATAFORMA',
    )
    expect(r.veredicto).toBe('fuera_por_objeto')
  })

  it('«INFRAESTRUCTURAS FÍSICAS» en plural ancla igual que el singular', () => {
    // Medición del 27-dic-2026: $717 millones en Soacha salían por los
    // muebles porque el ancla solo existía en singular.
    const r = leerObjeto(
      'ADECUACION INTEGRAL DE INFRAESTRUCTURAS FISICAS, DOTACION E '
      + 'INSTALACION DE MOBILIARIO PARA LAS INSTITUCIONES EDUCATIVAS',
    )
    expect(r.veredicto).toBe('adentro')
    expect(r.familia).toBe('mobiliario')
  })

  it('`INSTALACIONES` en plural sigue siendo ancla', () => {
    const r = leerObjeto('MANTENIMIENTO DE LAS INSTALACIONES Y DE SU ASCENSOR')
    expect(r.veredicto).toBe('adentro')
  })
})

describe('filtro por objeto · datacenter y centros de cómputo', () => {
  // Regla del relevo (27-dic-2026): un datacenter, un centro de cómputo o un
  // centro de datos COMO INSTALACIÓN nunca sale directo — NEG trabaja ahí.
  // Equipos sueltos de cómputo, sí.

  it('la infraestructura de los centros de cómputo queda por verificar', () => {
    const r = leerObjeto(
      'MANTENIMIENTO PREVENTIVO Y CORRECTIVO DE LA INFRAESTRUCTURA '
      + 'TECNOLOGICA DE LOS CENTROS DE COMPUTO DE LA FAC',
    )
    expect(r.veredicto).toBe('por_verificar')
    expect(r.motivo).toContain('centro de cómputo')
  })

  it('equipos sueltos de cómputo siguen saliendo', () => {
    const r = leerObjeto('ADQUISICION DE COMPUTADORES E IMPRESORAS PARA LA ENTIDAD')
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('computo')
  })

  it('el datacenter con UPS y subestación queda por verificar', () => {
    const r = leerObjeto(
      'MANTENIMIENTO DE LOS SISTEMAS DE AIRES ACONDICIONADOS, UPS, GENERADORES '
      + 'Y SUBESTACION DEL DATACENTER DE LA FAC',
    )
    expect(r.veredicto).toBe('por_verificar')
  })
})

describe('filtro por objeto · interventoría NUNCA se excluye', () => {
  it('una interventoría pelada entra y queda marcada', () => {
    const r = leerObjeto('INTERVENTORIA TECNICA AL CONTRATO DE OBRA')
    expect(r.veredicto).toBe('adentro')
    expect(r.es_interventoria).toBe(true)
  })

  it('la interventoría de una obra de familia ajena TAMBIÉN entra', () => {
    // El caso más fácil de romper: evaluar las familias antes que la marca
    // descartaría esta por la obra que vigila. La interventoría es trabajo de
    // oficina técnica, no la obra.
    const r = leerObjeto(
      'INTERVENTORIA AL MEJORAMIENTO DE LA MALLA VIAL DEL MUNICIPIO',
    )
    expect(r.veredicto).toBe('adentro')
    expect(r.es_interventoria).toBe(true)
    expect(r.familia).toBeNull()
  })

  it('un objeto sin interventoría no queda marcado', () => {
    expect(leerObjeto('MANTENIMIENTO DE CUBIERTA').es_interventoria).toBe(false)
  })
})

describe('filtro por objeto · andenes y las vías', () => {
  it('los andenes ENTRAN', () => {
    const r = leerObjeto('CONSTRUCCION DE ANDENES EN LA CARRERA 3 DEL MUNICIPIO')
    expect(r.veredicto).toBe('adentro')
  })

  it('`VIA` a secas no es término de ninguna familia', () => {
    // Si lo fuera, los andenes morirían con ella: casi todo andén se describe
    // junto a la vía sobre la que va.
    const todos = FAMILIAS_AJENAS.flatMap(f => f.terminos)
    expect(todos).not.toContain('VIA')
    expect(todos).not.toContain('VIAS')
  })

  it('la malla vial SALE', () => {
    const r = leerObjeto('MEJORAMIENTO DE LA MALLA VIAL URBANA')
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('vias')
  })

  it('«placa huella» SALE', () => {
    expect(leerObjeto('CONSTRUCCION DE PLACA HUELLA VEREDA EL ROBLE').veredicto)
      .toBe('fuera_por_objeto')
  })

  it('un andén que menciona pavimento queda por verificar, no fuera', () => {
    // ANDENES es ancla y aparece primero → entra.
    const r = leerObjeto('CONSTRUCCION DE ANDENES Y PAVIMENTO ADYACENTE')
    expect(r.veredicto).toBe('adentro')
  })
})

describe('filtro por objeto · planta eléctrica no es planta de tratamiento', () => {
  it('`PLANTA` a secas no es término de ninguna familia', () => {
    const todos = FAMILIAS_AJENAS.flatMap(f => f.terminos)
    expect(todos).not.toContain('PLANTA')
    expect(todos).not.toContain('PLANTAS')
  })

  it('una planta eléctrica ENTRA', () => {
    expect(leerObjeto('SUMINISTRO E INSTALACION DE PLANTA ELECTRICA DE EMERGENCIA').veredicto)
      .toBe('adentro')
  })

  it('«planta física» ENTRA', () => {
    expect(leerObjeto('MANTENIMIENTO DE LA PLANTA FISICA DE LA INSTITUCION').veredicto)
      .toBe('adentro')
  })

  it('una PTAR SALE', () => {
    const r = leerObjeto('OPTIMIZACION DE LA PLANTA DE TRATAMIENTO DE AGUAS RESIDUALES')
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('planta_tratamiento')
  })

  it('la sigla PTAR sola también SALE', () => {
    expect(leerObjeto('CONSTRUCCION DE PTAR PARA EL CORREGIMIENTO').familia)
      .toBe('planta_tratamiento')
  })
})

describe('filtro por objeto · frontera de palabra, nunca substring', () => {
  it('`ASEO` no casa dentro de `PASEO`', () => {
    const r = leerObjeto('CONSTRUCCION DEL PASEO PEATONAL DE LA PLAZA')
    expect(r.veredicto).toBe('adentro')
    expect(r.familia).toBeNull()
  })

  it('`VIAL` no casa dentro de otra palabra', () => {
    expect(leerObjeto('ESTUDIO DE SUELO ALUVIAL PARA CIMENTACION').veredicto)
      .toBe('adentro')
  })

  it('el aseo de verdad SÍ sale', () => {
    expect(leerObjeto('SERVICIO DE ASEO Y CAFETERIA PARA LAS DEPENDENCIAS').familia)
      .toBe('aseo')
  })

  it('las tildes del objeto no estorban: se normaliza igual que el léxico', () => {
    // La fuente escribe «vehículos» con tilde y el término va sin ella.
    expect(leerObjeto('Mantenimiento de vehículos del parque automotor').familia)
      .toBe('vehiculos')
  })
})

describe('filtro por objeto · objeto ilegible → por verificar, nunca fuera', () => {
  it('vacío, nulo e indefinido son ilegibles', () => {
    for (const v of ['', '   ', null, undefined]) {
      expect(objetoIlegible(v)).toBe(true)
      expect(leerObjeto(v).veredicto).toBe('por_verificar')
    }
  })

  it('solo un número es ilegible', () => {
    expect(objetoIlegible('046-2026')).toBe(true)
    expect(leerObjeto('MC-046-2026').veredicto).toBe('por_verificar')
  })

  it('«LICITACIÓN PÚBLICA» a secas es ilegible', () => {
    expect(objetoIlegible('LICITACIÓN PÚBLICA')).toBe(true)
    const r = leerObjeto('LICITACION PUBLICA')
    expect(r.veredicto).toBe('por_verificar')
    expect(r.ilegible).toBe(true)
    expect(r.motivo).toContain('no dice de qué trata')
  })

  it('«contrato de obra» a secas también', () => {
    expect(objetoIlegible('CONTRATO DE OBRA')).toBe(true)
  })

  it('un objeto real NO es ilegible aunque empiece con la frase de trámite', () => {
    expect(objetoIlegible('LICITACION PUBLICA PARA EL MANTENIMIENTO DE LA SEDE NORTE'))
      .toBe(false)
    expect(leerObjeto('LICITACION PUBLICA PARA EL MANTENIMIENTO DE LA SEDE NORTE').veredicto)
      .toBe('adentro')
  })

  it('ilegible gana sobre todo lo demás, pero la marca de interventoría sobrevive', () => {
    // Un objeto que solo dice «INTERVENTORIA» no dice de qué trata —va a
    // verificar— pero la etiqueta que la bandeja usa para separarla se
    // conserva: la marca describe el texto, no el veredicto.
    const r = leerObjeto('INTERVENTORIA')
    expect(r.ilegible).toBe(true)
    expect(r.veredicto).toBe('por_verificar')
    expect(r.es_interventoria).toBe(true)
  })
})

describe('filtro por objeto · las familias de la instrucción están todas', () => {
  // La instrucción nombró quince familias. Si alguien borra una, este test lo
  // dice; si agrega otra, hay que agregarla aquí a conciencia.
  // `mobiliario` se agregó el 27-dic-2026 por el caso `MIN 18-26` (ver el
  // bloque de esa entrada en `filtroObjeto.ts`).
  const esperadas = [
    'ascensores', 'extintores', 'aire_acondicionado', 'vehiculos', 'computo',
    'mobiliario', 'aseo', 'vigilancia', 'seguros', 'alimentos', 'combustible',
    'vias', 'acueducto', 'alcantarillado', 'planta_tratamiento',
  ]

  it('están las quince claves, sin sobras ni faltas', () => {
    expect([...CLAVES_FAMILIAS_AJENAS].sort()).toEqual([...esperadas].sort())
  })

  it('cada una excluye al menos un objeto de ejemplo', () => {
    const ejemplos: Record<string, string> = {
      ascensores: 'MANTENIMIENTO DE ASCENSORES',
      extintores: 'RECARGA DE EXTINTORES',
      aire_acondicionado: 'MANTENIMIENTO DE AIRE ACONDICIONADO',
      vehiculos: 'MANTENIMIENTO DE VEHICULOS',
      computo: 'SUMINISTRO DE COMPUTADORES',
      mobiliario: 'SUMINISTRO DE ESTANTERIA METALICA PARA EL ARCHIVO',
      aseo: 'SERVICIO DE ASEO',
      vigilancia: 'SERVICIO DE VIGILANCIA',
      seguros: 'CONTRATACION DE SEGUROS GENERALES',
      alimentos: 'SUMINISTRO DE ALIMENTOS',
      combustible: 'SUMINISTRO DE COMBUSTIBLE',
      vias: 'MEJORAMIENTO DE MALLA VIAL',
      acueducto: 'OPTIMIZACION DEL ACUEDUCTO VEREDAL',
      alcantarillado: 'CONSTRUCCION DE ALCANTARILLADO SANITARIO',
      planta_tratamiento: 'CONSTRUCCION DE PTAP',
    }
    for (const clave of esperadas) {
      const r = leerObjeto(ejemplos[clave])
      expect(r.veredicto, `${clave}: ${ejemplos[clave]}`).toBe('fuera_por_objeto')
      expect(r.familia, ejemplos[clave]).toBe(clave)
    }
  })

  it('ningún término trae tildes ni minúsculas', () => {
    // El filtro compara contra texto ya normalizado: una tilde en la lista
    // volvería al término inalcanzable, y en silencio.
    for (const f of FAMILIAS_AJENAS) {
      for (const t of f.terminos) {
        expect(t, `${f.clave} → ${t}`).toBe(t.toUpperCase())
        expect(t.normalize('NFD'), `${f.clave} → ${t}`).not.toMatch(/[\u0300-\u036f]/)
      }
    }
    for (const a of ANCLAS_NEG) expect(a).toBe(a.toUpperCase())
    for (const c of CONECTORES_SUBORDINANTES) expect(c).toBe(c.toUpperCase())
  })

  it('`POLIZA` a secas NO es término: aparece como requisito en objetos de obra', () => {
    const todos = FAMILIAS_AJENAS.flatMap(f => f.terminos)
    expect(todos).not.toContain('POLIZA')
    expect(leerObjeto('MANTENIMIENTO DE SEDES, EL CONTRATISTA DEBE CONSTITUIR POLIZA').veredicto)
      .toBe('adentro')
  })
})

describe('filtro por objeto · pureza y estabilidad', () => {
  it('el mismo texto da la misma respuesta', () => {
    const t = 'MANTENIMIENTO DE ASCENSORES DE LA SEDE'
    expect(leerObjeto(t)).toEqual(leerObjeto(t))
  })

  it('un objeto del oficio de NEG entra sin familia ni motivo', () => {
    const r = leerObjeto(
      'MANTENIMIENTO CORRECTIVO DE LA CUBIERTA Y REDES ELECTRICAS DE LA SEDE',
    )
    expect(r).toEqual({
      veredicto: 'adentro', familia: null, motivo: null,
      es_interventoria: false, ilegible: false,
    })
  })

  it('un descarte siempre trae motivo legible y familia', () => {
    for (const f of FAMILIAS_AJENAS) {
      const r = leerObjeto(`SERVICIO DE ${f.terminos[0]} PARA LA ENTIDAD`)
      if (r.veredicto === 'fuera_por_objeto') {
        expect(r.motivo, f.clave).toBeTruthy()
        expect(r.familia, f.clave).toBeTruthy()
      }
    }
  })
})

describe('filtro por objeto · lo que corrigió la medición contra el radar vivo', () => {
  // Los tres objetos de abajo son REALES, de la cola del 27-dic-2026. Cada uno
  // destapó un término mal puesto que ninguna prueba inventada habría hallado:
  // las palabras que fallan son las que uno no sospecha.

  it('un UPS NO es comida: «sistemas de ALIMENTACIÓN ININTERRUMPIDA»', () => {
    // [CMC 028 MT 2026]. `ALIMENTACION` a secas lo sacaba como alimentos —
    // siendo trabajo eléctrico, de lo más nuestro que hay.
    const r = leerObjeto(
      'PRESTACIÓN DE SERVICIOS DE MANTENIMIENTO PREVENTIVO Y CORRECTIVO CON '
      + 'INCLUSIÓN DE REPUESTOS PARA LOS SISTEMAS DE ALIMENTACIÓN ININTERRUMPIDA',
    )
    expect(r.veredicto).toBe('adentro')
    expect(r.familia).toBeNull()
  })

  it('«alimentación eléctrica» tampoco es comida', () => {
    expect(leerObjeto('ADECUACION DE LA ALIMENTACION ELECTRICA DE LA SEDE').veredicto)
      .toBe('adentro')
  })

  it('la obra del comedor escolar NO es comida: la segunda medición lo atrapó', () => {
    // [PBR-26-SAMC-005]. Lo introdujo la PRIMERA corrección —agregué
    // `RESTAURANTE ESCOLAR` a la familia— y la segunda medición lo sacó. Un
    // restaurante escolar es un edificio tanto como un servicio de comida: la
    // frase sola no distingue cuál, y aquí el verbo dice obra.
    const r = leerObjeto(
      'MEJORAMIENTO DEL RESTAURANTE ESCOLAR INSTITUCIÓN EDUCATIVA NORMAL '
      + 'SUPERIOR DEL MUNICIPIO DE PUERTO BERRÍO',
    )
    expect(r.veredicto).toBe('adentro')
    expect(r.familia).toBeNull()
  })

  it('la comida de verdad SIGUE saliendo', () => {
    for (const o of [
      'SUMINISTRO DE ALIMENTOS PARA EL INTERNADO',
      'CONTRATAR LA ALIMENTACION ESCOLAR DEL MUNICIPIO',
      'SUMINISTRO DE REFRIGERIOS PARA EL EVENTO',
    ]) {
      expect(leerObjeto(o).familia, o).toBe('alimentos')
    }
  })

  it('un extintor portátil NO es un computador portátil', () => {
    // [MC-019-2026]. `PORTATIL` a secas casaba aquí y atribuía el descarte a
    // cómputo: el veredicto podía coincidir, el motivo impreso era falso.
    const r = leerObjeto(
      'REALIZAR LA REVISIÓN, MANTENIMIENTO, RECARGA Y ADQUISICIÓN DE EQUIPOS '
      + 'PORTÁTILES PARA LA EXTINCIÓN DE INCENDIO',
    )
    expect(r.familia).not.toBe('computo')
  })

  it('el cómputo de verdad sigue saliendo, portátiles incluidos', () => {
    expect(leerObjeto('SUMINISTRO DE COMPUTADORES PORTATILES PARA LA ENTIDAD').familia)
      .toBe('computo')
    expect(leerObjeto('MANTENIMIENTO DE EQUIPOS DE COMPUTO').familia).toBe('computo')
  })

  it('el data center entra: la climatización va al final de una lista nuestra', () => {
    // [SAMC 2026-0800]. Salía excluido ENTERO por la última palabra de un
    // objeto que empieza por infraestructura física y eléctrica.
    const r = leerObjeto(
      'MEJORAMIENTO Y ADECUACIÓN DE LA INFRAESTRUCTURA FÍSICA, ELÉCTRICA, '
      + 'FIBRA ÓPTICA Y CLIMATIZACIÓN DEL DATA CENTER',
    )
    expect(r.veredicto).toBe('adentro')
    // Se deja constancia de que la familia se vio y se dejó pasar.
    expect(r.familia).toBe('aire_acondicionado')
  })

  it('el aire acondicionado como SUJETO sigue saliendo', () => {
    expect(leerObjeto(
      'MANTENIMIENTO PREVENTIVO Y CORRECTIVO DE LOS SISTEMAS DE AIRES ACONDICIONADOS',
    ).veredicto).toBe('fuera_por_objeto')
  })
})

// ── EL MOTIVO FALSO DE `MIN 18-26` (27-dic-2026) ─────────────────────────
//
// Un motivo falso es peor que ninguno: quien revisa la bandeja aprende a
// confiar en esa frase, y el día que diga «cómputo» sobre una obra eléctrica
// nadie va a ir a mirar.
describe('filtro por objeto · el caso MIN 18-26', () => {
  const OBJETO = 'Prestar el servicio de mantenimiento preventivo y correctivo '
    + 'a las estanterías de los centros de Computadores para Educar.'

  it('queda fuera por los MUEBLES, no por los computadores', () => {
    const r = leerObjeto(OBJETO)
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('mobiliario')
    expect(r.motivo).toContain('mobiliario')
    // Lo único de cómputo en esa frase es el nombre de la entidad.
    expect(r.motivo).not.toContain('cómputo')
  })

  it('un proceso que SÍ es de cómputo sigue saliendo por cómputo', () => {
    const r = leerObjeto('MANTENIMIENTO DE LOS EQUIPOS DE COMPUTO DE LA SEDE')
    expect(r.familia).toBe('computo')
  })

  it('una estantería DE PASO en una obra nuestra no excluye', () => {
    // El conector sigue mandando: la estantería va de paso.
    const r = leerObjeto('ADECUACION DE LA SEDE ADMINISTRATIVA, INCLUYE '
      + 'SUMINISTRO DE ESTANTERIA PARA EL ARCHIVO')
    expect(r.veredicto).toBe('adentro')
    expect(r.familia).toBe('mobiliario')
  })
})

describe('filtro por objeto · el aviso derivado al leer', () => {
  // Derivado al leer, como el de mipymes: no se escribe en el documento. La
  // pantalla lo muestra solo en los vivos; esta función no sabe de estados.

  it('da la frase exacta con el nombre de la familia', () => {
    const aviso = avisoPorObjeto(
      'CONSTRUCCION DEL SISTEMA DE ACUEDUCTO DE LA VEREDA',
    )
    expect(aviso).toBe(
      'Posible fuera de oficio: acueducto. Si no es de NEG, descártalo con ese motivo',
    )
  })

  it('no avisa sobre lo que entra', () => {
    expect(avisoPorObjeto('MANTENIMIENTO LOCATIVO DE LA SEDE')).toBeNull()
  })

  it('un «por verificar» avisa con OTRA frase: revisar no es descartar', () => {
    // La frase del descarte empujaría a descartar justo lo que hay que leer.
    const obj = 'MANTENIMIENTO DE LA INFRAESTRUCTURA TECNOLOGICA DE LOS '
      + 'CENTROS DE COMPUTO DE LA FAC'
    expect(leerObjeto(obj).veredicto).toBe('por_verificar')
    expect(avisoPorObjeto(obj)).toBe('Revisa el alcance: menciona cómputo e impresoras')
  })

  it('la frase del ejemplo de la instrucción, con ascensores', () => {
    const obj = 'MANTENIMIENTO DE LOS ASCENSORES INSTALADOS EN LA TORRE DE '
      + 'CONTROL DEL AEROPUERTO'
    expect(leerObjeto(obj).veredicto).toBe('por_verificar')
    expect(avisoPorObjeto(obj)).toBe('Revisa el alcance: menciona ascensores')
  })

  it('un objeto ilegible no avisa nada', () => {
    for (const v of ['', '   ', null, undefined, 'LICITACION PUBLICA']) {
      expect(avisoPorObjeto(v)).toBeNull()
    }
  })
})

describe('filtro por objeto · el objeto EMPIEZA por obra de infraestructura', () => {
  // El caso que destapó la regla: NEG participó en este proceso y el filtro lo
  // sacaba por los muebles del final.

  it('el caso real: adecuación y mejoramiento de infraestructura, y después mobiliario', () => {
    const r = leerObjeto(
      'REALIZAR LA ADECUACIÓN, MEJORAMIENTO DE INFRAESTRUCTURA, ENTREGA E '
      + 'INSTALACIÓN DE MOBILIARIO PARA LAS NUEVAS SEDES DE LA UAEMC '
      + '(TUNJA, IBAGUÉ, PROVIDENCIA Y ARMENIA)',
    )
    expect(r.veredicto).toBe('por_verificar')
    expect(r.familia).toBe('mobiliario')
    expect(r.motivo).toContain('empieza por obra de infraestructura')
  })

  it('sirve con los cuatro verbos', () => {
    for (const v of ['ADECUACION', 'MEJORAMIENTO', 'MANTENIMIENTO', 'CONSTRUCCION']) {
      const r = leerObjeto(`${v} DE LA INFRAESTRUCTURA DEL MUNICIPIO Y DOTACION `
        + 'DE MOBILIARIO ESCOLAR')
      expect(r.veredicto, v).toBe('por_verificar')
    }
  })

  it('la infraestructura VIAL, de acueducto, alcantarillado o agua potable sale igual', () => {
    for (const q of ['VIAL', 'DE ACUEDUCTO', 'DE ALCANTARILLADO', 'DE AGUA POTABLE']) {
      const r = leerObjeto(`MEJORAMIENTO DE LA INFRAESTRUCTURA ${q} DEL MUNICIPIO, `
        + 'INCLUYE SUMINISTRO DE MOBILIARIO')
      expect(r.veredicto, q).toBe('fuera_por_objeto')
    }
  })

  it('la tecnológica sigue la regla del datacenter: no sale directo', () => {
    const r = leerObjeto('MEJORAMIENTO DE LA INFRAESTRUCTURA TECNOLOGICA: '
      + 'SUMINISTRO DE COMPUTADORES')
    expect(r.veredicto).toBe('por_verificar')
    expect(r.motivo).toContain('centro de cómputo o datacenter')
  })

  it('pero no cuando el objeto SOLO COMPRA: son equipos sueltos', () => {
    // El caso real `STD-MC-CV-009-2026`: la instalación es el destino de una
    // compra de repuestos, no el trabajo.
    const r = leerObjeto('ADQUISICION DE REPUESTOS Y ACCESORIOS PARA EQUIPOS DE '
      + 'COMPUTO E INFRAESTRUCTURA TECNOLOGICA DE LAS ENTIDADES DEL MUNICIPIO')
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('computo')
  })

  it('un suministro pelado para un datacenter tampoco rescata', () => {
    const r = leerObjeto('SUMINISTRO DE COMPUTADORES PARA EL DATA CENTER DE LA ENTIDAD')
    expect(r.veredicto).toBe('fuera_por_objeto')
  })

  it('CLAVE: pero el TRABAJO sobre un centro de cómputo sí pide lectura', () => {
    // Caso real del Radar vivo (`SDMUJER-MC-016-2026`), y la razón de que la
    // regla mire el verbo y no la posición: el centro de cómputo va al final y
    // el objeto es exactamente el trabajo de NEG.
    const r = leerObjeto('Prestar el servicio de mantenimiento preventivo y '
      + 'correctivo incluido repuestos, para el aire acondicionado instalado en '
      + 'el Centro de Cómputo de la Sede Central')
    expect(r.veredicto).toBe('por_verificar')
    expect(r.motivo).toContain('centro de cómputo o datacenter')
  })

  it('un suministro CON instalación ya no es «solo una compra»', () => {
    expect(esSoloUnaCompra(normalizarObjeto(
      'ADQUISICION DE REPUESTOS PARA EQUIPOS DE COMPUTO'))).toBe(true)
    expect(esSoloUnaCompra(normalizarObjeto(
      'SUMINISTRO E INSTALACION DE EQUIPOS DE COMPUTO'))).toBe(false)
    expect(esSoloUnaCompra(normalizarObjeto(
      'MANTENIMIENTO DE EQUIPOS DE COMPUTO'))).toBe(false)
  })

  it('«infraestructura» a secas NO es ancla fuera de la apertura', () => {
    // Nombrada DESPUÉS de la familia no rescata nada: si lo hiciera, bastaría
    // con que un pliego dijera «infraestructura» en cualquier parte.
    const r = leerObjeto('SUMINISTRO E INSTALACION DE ASCENSORES PARA LA '
      + 'INFRAESTRUCTURA DE LA ENTIDAD')
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('ascensores')
  })

  it('el verbo tiene que estar al PRINCIPIO, no en la mitad de la frase', () => {
    // Acá el trabajo es el aseo; el mantenimiento de infraestructura aparece
    // como una cláusula más, nueve palabras adentro.
    const r = leerObjeto('PRESTACION DEL SERVICIO INTEGRAL DE ASEO Y CAFETERIA '
      + 'CON PERSONAL PARA EL MANTENIMIENTO DE LA INFRAESTRUCTURA')
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('aseo')
  })

  it('la familia tiene que venir DESPUÉS de la infraestructura', () => {
    // «vehículos … mantenimiento de infraestructura» es un contrato de
    // vehículos con una cláusula de obra, no al revés.
    const r = leerObjeto('MANTENIMIENTO PREVENTIVO DE VEHICULOS Y DE LA '
      + 'INFRAESTRUCTURA DE LA SEDE')
    expect(r.veredicto).toBe('fuera_por_objeto')
    expect(r.familia).toBe('vehiculos')
  })
})
