/**
 * EL FILTRO POR OBJETO — uno solo, compartido por el radar y por la puerta
 * =======================================================================
 *
 * Hasta hoy la única exclusión por texto era `NEGATIVOS_NEG` (una palabra que
 * veta) y la única exclusión por código era `CLASES_FUERA_DE_ALCANCE_NEG`
 * (calderas e instrumentación). Entre las dos se escapaba la mayor parte del
 * ruido real de la bandeja: ascensores, extintores, aire acondicionado,
 * vehículos, aseo, vigilancia, alimentos, combustible, y las obras de
 * infraestructura que NEG no persigue (vías, acueducto, alcantarillado,
 * plantas de tratamiento).
 *
 * ──────────────────────────────────────────────────────────────────────────
 * LA REGLA QUE HACE DIFÍCIL ESTO
 * ──────────────────────────────────────────────────────────────────────────
 *
 * No se trata de si la palabra APARECE, sino de DE QUÉ TRATA el objeto:
 *
 *   «Mantenimiento de ascensores del edificio»          → FUERA
 *   «Adecuación del edificio, incluye ascensor»         → ENTRA
 *
 * Las dos traen `ASCENSOR` y las dos traen `EDIFICIO`. Un filtro por
 * substring las trata igual y se lleva por delante trabajo real: la medición
 * previa halló 8 procesos de este segundo tipo que SÍ eran de NEG.
 *
 * Lo que las distingue es la POSICIÓN y el CONECTOR. Por eso este filtro no
 * pregunta «¿está la palabra?» sino tres cosas, en este orden:
 *
 *   1. ¿La familia ajena aparece DESPUÉS de un conector subordinante
 *      («incluye», «así como», «entre otros»)? → va de paso. ENTRA.
 *   2. ¿Hay un ancla del oficio de NEG (sede, edificio, cubierta, andén,
 *      torre, subestación…) ANTES de la familia ajena? → el trabajo es
 *      nuestro y la familia se nombra aguas abajo. ENTRA.
 *   3. ¿Hay un ancla pero DESPUÉS? → no alcanza a decidirse. POR VERIFICAR.
 *   4. ¿Ninguna de las anteriores? → la familia ajena es el sujeto. FUERA.
 *
 * El paso 3 existe porque la alternativa honesta —elegir— sería adivinar. Se
 * midió cuánto pesa: de 146 procesos de las cuatro familias de obra en una
 * ventana de 45 días, solo 6 nombraban además un ancla. Es decir, el cajón
 * de «por verificar» por esta vía es del orden del 4 % de los descartes, no
 * una compuerta que deje todo a medias.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * LO QUE NUNCA SE EXCLUYE
 * ──────────────────────────────────────────────────────────────────────────
 *
 * **INTERVENTORÍA NO SE EXCLUYE.** NEG quiere entrar a interventorías. Lo
 * único que hace este filtro con ellas es MARCARLAS (`es_interventoria`) para
 * que la bandeja las pueda separar y avisar «revisa la experiencia exigida».
 * Marcar no es descartar, y aquí la diferencia importa: una interventoría de
 * vías es interventoría —trabajo de oficina técnica— y no la obra de vías
 * que no perseguimos, así que la marca se evalúa ANTES que las familias.
 *
 * **ANDENES SÍ.** `ANDEN`/`SARDINEL`/`BORDILLO` son anclas del oficio, no
 * familia ajena. Un andén se construye junto a una vía y lo dirá el objeto;
 * si `VIA` fuera término de exclusión, los andenes morirían con ella. Por eso
 * la familia «vías» se reconoce por `MALLA VIAL`, `PLACA HUELLA`,
 * `PAVIMENTO`, `AFIRMADO`, `CARRETERA` — nunca por `VIA` a secas.
 *
 * **PLANTA ELÉCTRICA NO ES PLANTA DE TRATAMIENTO.** La familia se reconoce
 * por `PLANTA DE TRATAMIENTO`, `PTAR` y `PTAP`. `PLANTA` sola no es término
 * de nadie: aparece en «planta física», «planta eléctrica» y «planta de
 * emergencia», que son trabajo nuestro.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * CÓMO SE COMPARA
 * ──────────────────────────────────────────────────────────────────────────
 *
 * Todo corre sobre `normalizarObjeto` del léxico —la MISMA normalización que
 * usa el vocabulario de NEG, no una segunda— que deja mayúsculas sin tildes y
 * convierte cualquier cosa que no sea letra o dígito en espacio. Por eso los
 * términos se escriben SIN TILDES: `CLIMATIZACION`, no `climatización`.
 *
 * La comparación es por FRONTERA DE PALABRA, nunca substring. `VIAL` no debe
 * casar dentro de `ALUVIAL`, ni `ASEO` dentro de `PASEO`. Como el texto
 * normalizado tiene espacios simples, basta con buscar la frase rodeada de
 * espacios sobre un texto con espacios en los extremos.
 */

import { normalizarObjeto } from '../../types/sigp/vocabularioNeg'

// ───────────────────────────────────────────────────────────────────────────
// LAS FAMILIAS AJENAS
// ───────────────────────────────────────────────────────────────────────────
//
// `clave` es estable y se persiste en los conteos: no se renombra sin migrar.
// `nombre` es para la pantalla. Los términos van sin tildes y en mayúsculas.

export interface FamiliaAjena {
  readonly clave: string
  readonly nombre: string
  readonly terminos: readonly string[]
}

export const FAMILIAS_AJENAS: readonly FamiliaAjena[] = [
  {
    clave: 'ascensores',
    nombre: 'ascensores',
    terminos: ['ASCENSOR', 'ASCENSORES'],
  },
  {
    clave: 'extintores',
    nombre: 'extintores',
    terminos: ['EXTINTOR', 'EXTINTORES'],
  },
  {
    clave: 'aire_acondicionado',
    nombre: 'aire acondicionado',
    // `SPLIT` y `HVAC` entran porque son como se nombra el equipo en los
    // pliegos; `CLIMATIZACION` y `REFRIGERACION` cubren el resto del gremio.
    terminos: [
      'AIRE ACONDICIONADO', 'AIRES ACONDICIONADOS', 'ACONDICIONADORES DE AIRE',
      'CLIMATIZACION', 'REFRIGERACION', 'HVAC', 'SPLIT',
    ],
  },
  {
    clave: 'vehiculos',
    nombre: 'vehículos',
    terminos: [
      'VEHICULO', 'VEHICULOS', 'AUTOMOTOR', 'AUTOMOTORES', 'PARQUE AUTOMOTOR',
      'MOTOCICLETA', 'MOTOCICLETAS', 'LLANTAS', 'CAMPERO', 'CAMIONETA',
    ],
  },
  {
    clave: 'computo',
    nombre: 'cómputo e impresoras',
    terminos: [
      'COMPUTO', 'COMPUTADOR', 'COMPUTADORES', 'COMPUTADORA', 'COMPUTADORAS',
      // `PORTATIL` a secas estuvo aquí y la medición lo sacó: casaba en
      // «equipos PORTÁTILES para la extinción de incendio». Un portátil de
      // cómputo se nombra con su sustantivo al lado.
      'COMPUTADOR PORTATIL', 'COMPUTADORES PORTATILES',
      'IMPRESORA', 'IMPRESORAS', 'FOTOCOPIADORA',
      'FOTOCOPIADORAS', 'TONER', 'TONERES',
    ],
  },
  {
    clave: 'mobiliario',
    nombre: 'mobiliario y estantería',
    // ── EL CASO `MIN 18-26` (medición del 27-dic-2026) ──────────────────
    //
    // «Prestar el servicio de mantenimiento preventivo y correctivo a las
    // ESTANTERÍAS de los centros de Computadores para Educar.»
    //
    // Salía excluido con el motivo «cómputo e impresoras», y era FALSO: lo
    // único de cómputo en esa frase es el NOMBRE DE LA ENTIDAD. El proceso
    // sí queda fuera —arreglar estanterías no es nuestro oficio— pero por
    // los muebles, no por los computadores.
    //
    // Importa más de lo que parece: un motivo falso es peor que ninguno.
    // Quien revisa la bandeja aprende a confiar en esa frase, y el día que
    // diga «cómputo» sobre una obra eléctrica nadie va a ir a mirar.
    // `ESTANTERIA` va ANTES que `COMPUTADORES` en el texto, y la familia que
    // gana es la que aparece primero — por eso con esta entrada el motivo
    // sale correcto sin tocar nada más.
    //
    // ⚠ LA CAUSA DE FONDO SIGUE VIVA: el nombre de la entidad viaja dentro
    // del objeto y el filtro lo lee como si fuera el trabajo. Acá queda
    // tapado por el orden de las palabras, no resuelto. Ver la pregunta
    // abierta en el resumen del 27-dic-2026.
    terminos: [
      'ESTANTERIA', 'ESTANTERIAS', 'ESTANTE', 'ESTANTES',
      'MOBILIARIO', 'MUEBLES DE OFICINA', 'ARCHIVADOR', 'ARCHIVADORES',
    ],
  },
  {
    clave: 'aseo',
    nombre: 'aseo y cafetería',
    // `ASEO` sola es segura con frontera de palabra (no casa en `PASEO`).
    terminos: ['ASEO', 'CAFETERIA', 'LIMPIEZA Y DESINFECCION'],
  },
  {
    clave: 'vigilancia',
    nombre: 'vigilancia',
    terminos: ['VIGILANCIA', 'SEGURIDAD PRIVADA', 'CELADURIA'],
  },
  {
    clave: 'seguros',
    nombre: 'seguros',
    // `POLIZA` a secas queda FUERA de la lista a propósito: aparece como
    // requisito dentro de objetos de obra («…constituir póliza de
    // cumplimiento») y descartaría trabajo real.
    terminos: ['SEGUROS', 'POLIZA DE SEGURO', 'POLIZAS DE SEGURO', 'TODO RIESGO'],
  },
  {
    clave: 'alimentos',
    nombre: 'alimentos',
    // `ALIMENTACION` a secas estuvo en esta lista y la medición contra el
    // radar vivo la sacó: «SISTEMAS DE ALIMENTACIÓN ININTERRUMPIDA» es un UPS
    // —trabajo eléctrico de NEG, de lo más nuestro que hay— y salía como
    // comida. También la mataría «alimentación eléctrica». La palabra que
    // nombra el gremio es ALIMENTOS; la otra nombra la corriente.
    terminos: [
      // `RESTAURANTE ESCOLAR` lo agregué yo en la primera corrección y la
      // segunda medición lo sacó en el acto: «MEJORAMIENTO DEL RESTAURANTE
      // ESCOLAR DE LA INSTITUCIÓN EDUCATIVA» es OBRA CIVIL en un colegio —
      // trabajo de NEG. El restaurante escolar es un edificio tanto como un
      // servicio de comida, y el objeto no distingue cuál por la frase sola.
      'ALIMENTOS', 'ALIMENTACION ESCOLAR', 'REFRIGERIOS', 'RACIONES',
      'VIVERES', 'COMPLEMENTO ALIMENTARIO',
    ],
  },
  {
    clave: 'combustible',
    nombre: 'combustible',
    terminos: ['COMBUSTIBLE', 'COMBUSTIBLES', 'GASOLINA', 'ACPM', 'DIESEL'],
  },
  {
    clave: 'vias',
    nombre: 'vías',
    // NUNCA `VIA` a secas — ver el encabezado: los andenes morirían con ella.
    terminos: [
      'MALLA VIAL', 'PLACA HUELLA', 'PLACAS HUELLA', 'PAVIMENTO', 'PAVIMENTOS',
      'PAVIMENTACION', 'REPAVIMENTACION', 'AFIRMADO', 'CARRETERA', 'CARRETERAS',
      'VIA TERCIARIA', 'VIAS TERCIARIAS', 'PARCHEO', 'INFRAESTRUCTURA VIAL',
    ],
  },
  {
    clave: 'acueducto',
    nombre: 'acueducto',
    terminos: ['ACUEDUCTO', 'ACUEDUCTOS'],
  },
  {
    clave: 'alcantarillado',
    nombre: 'alcantarillado',
    terminos: ['ALCANTARILLADO', 'ALCANTARILLADOS', 'SUMIDERO', 'SUMIDEROS'],
  },
  {
    clave: 'planta_tratamiento',
    nombre: 'plantas de tratamiento',
    // NUNCA `PLANTA` a secas — ver el encabezado.
    terminos: [
      'PLANTA DE TRATAMIENTO', 'PLANTAS DE TRATAMIENTO', 'PTAR', 'PTAP',
    ],
  },
] as const

/**
 * ANCLAS DEL OFICIO DE NEG
 *
 * Sustantivos que dicen que el trabajo es sobre una EDIFICACIÓN o una
 * ESTRUCTURA nuestra. No son el léxico de NEG (ese dice qué se HACE:
 * mantenimiento, adecuación, impermeabilización); estas dicen SOBRE QUÉ.
 *
 * Su único papel es resolver la posición frente a una familia ajena. Un ancla
 * por sí sola no mete a nadie: si no hay familia ajena, el filtro no opina.
 */
export const ANCLAS_NEG: readonly string[] = [
  'SEDE', 'SEDES', 'EDIFICIO', 'EDIFICIOS', 'EDIFICACION', 'EDIFICACIONES',
  'INSTALACION', 'INSTALACIONES', 'LOCATIVA', 'LOCATIVAS', 'PLANTA FISICA',
  // Pedidas por la medición contra el radar vivo: «MEJORAMIENTO Y ADECUACIÓN
  // DE LA INFRAESTRUCTURA FÍSICA, ELÉCTRICA, FIBRA ÓPTICA Y CLIMATIZACIÓN DEL
  // DATA CENTER» salía excluido ENTERO por la última palabra de una lista que
  // empieza por lo más nuestro que hay.
  'INFRAESTRUCTURA FISICA', 'INFRAESTRUCTURA ELECTRICA', 'RED ELECTRICA',
  'REDES ELECTRICAS', 'FIBRA OPTICA', 'UPS', 'PLANTA ELECTRICA',
  'CUBIERTA', 'CUBIERTAS', 'FACHADA', 'FACHADAS',
  'ANDEN', 'ANDENES', 'SARDINEL', 'SARDINELES', 'BORDILLO', 'BORDILLOS',
  'TORRE', 'TORRES', 'SUBESTACION', 'SUBESTACIONES',
  'AULA', 'AULAS', 'BATERIA SANITARIA', 'BATERIAS SANITARIAS',
  'UNIDAD SANITARIA', 'UNIDADES SANITARIAS',
] as const

/**
 * CONECTORES SUBORDINANTES
 *
 * Lo que viene después de uno de estos va DE PASO, no es el sujeto. Es la
 * pieza que salva «adecuación del edificio, INCLUYE ascensor».
 */
export const CONECTORES_SUBORDINANTES: readonly string[] = [
  'INCLUYE', 'INCLUYENDO', 'INCLUIDO', 'INCLUIDOS', 'INCLUIDA', 'INCLUIDAS',
  'INCLUSIVE', 'ASI COMO', 'Y DEMAS', 'ENTRE OTROS', 'ENTRE OTRAS',
  'ADEMAS DE', 'TALES COMO', 'COMPRENDE', 'CONSISTENTE EN',
] as const

/**
 * FRASES DE RELLENO QUE NO DICEN NADA
 *
 * Un objeto que se reduce a esto no se puede clasificar: no es que esté fuera,
 * es que no dice de qué trata. Va a «por verificar», nunca al Radar.
 */
const RELLENO: readonly string[] = [
  'LICITACION PUBLICA', 'CONTRATACION', 'PROCESO DE CONTRATACION',
  'MINIMA CUANTIA', 'SELECCION ABREVIADA', 'CONVOCATORIA PUBLICA',
  'INVITACION PUBLICA', 'CONTRATO DE OBRA', 'CONTRATO', 'OBRA PUBLICA',
  'SUBASTA INVERSA', 'REGIMEN ESPECIAL', 'CONCURSO DE MERITOS',
] as const

// ───────────────────────────────────────────────────────────────────────────
// COMPARACIÓN POR FRONTERA DE PALABRA
// ───────────────────────────────────────────────────────────────────────────

/**
 * Índice de la primera aparición de `frase` como palabra completa dentro de
 * `norm`, o -1. `norm` debe venir de `normalizarObjeto`.
 *
 * El truco de los espacios en los extremos evita construir una expresión
 * regular por término (y evita tener que escapar nada): como el texto
 * normalizado solo tiene espacios simples, ` ASEO ` no puede casar dentro de
 * ` PASEO `. El índice devuelto es el de la palabra, no el del espacio.
 */
function indiceDePalabra(norm: string, frase: string): number {
  if (norm === '' || frase === '') return -1
  const i = ` ${norm} `.indexOf(` ${frase} `)
  return i < 0 ? -1 : i
}

/** El menor índice entre varias frases, o -1 si ninguna aparece. */
function primerIndice(norm: string, frases: readonly string[]): number {
  let menor = -1
  for (const f of frases) {
    const i = indiceDePalabra(norm, f)
    if (i >= 0 && (menor < 0 || i < menor)) menor = i
  }
  return menor
}

// ───────────────────────────────────────────────────────────────────────────
// ILEGIBLE
// ───────────────────────────────────────────────────────────────────────────

/**
 * Un objeto es ilegible cuando no permite decidir nada: viene vacío, es solo
 * un número o una referencia, o se reduce a una frase de trámite.
 *
 * Esto NO es una exclusión: es la admisión de que no se sabe. Por eso el
 * veredicto es «por verificar» y no «fuera».
 */
export function objetoIlegible(objeto: string | null | undefined): boolean {
  const norm = normalizarObjeto(objeto)
  if (norm === '') return true

  // Sin una sola letra: es un número de proceso, un código, una fecha.
  if (!/[A-ZÑÜ]/.test(norm)) return true

  // Quitadas las frases de trámite, ¿queda algo?
  let resto = ` ${norm} `
  for (const f of RELLENO) resto = resto.split(` ${f} `).join(' ')
  const tokens = resto.trim().split(/\s+/).filter(t => t !== '' && /[A-ZÑÜ]/.test(t))

  // Menos de dos palabras con letras no alcanza para decir de qué trata.
  // «LICITACION PUBLICA» cae aquí; «MANTENIMIENTO SEDE NORTE» no.
  return tokens.length < 2
}

// ───────────────────────────────────────────────────────────────────────────
// LA LECTURA
// ───────────────────────────────────────────────────────────────────────────

export type VeredictoObjeto = 'adentro' | 'fuera_por_objeto' | 'por_verificar'

export interface LecturaObjeto {
  /** Qué hacer con el proceso según su objeto. */
  readonly veredicto: VeredictoObjeto
  /** Clave de la familia ajena que decidió, o null. */
  readonly familia: string | null
  /** Frase legible para la pantalla y la auditoría, o null si entra limpio. */
  readonly motivo: string | null
  /**
   * El objeto habla de interventoría. NO excluye: la bandeja la separa y
   * avisa «revisa la experiencia exigida».
   */
  readonly es_interventoria: boolean
  /** El objeto no permite decidir (vacío, un número, una frase de trámite). */
  readonly ilegible: boolean
}

const LIMPIO: LecturaObjeto = {
  veredicto: 'adentro', familia: null, motivo: null,
  es_interventoria: false, ilegible: false,
}

/**
 * Lee el objeto y dice qué hacer con él. Función PURA: mismo texto, misma
 * respuesta, sin fecha, sin configuración y sin red.
 */
export function leerObjeto(objeto: string | null | undefined): LecturaObjeto {
  const norm = normalizarObjeto(objeto)
  const es_interventoria = indiceDePalabra(norm, 'INTERVENTORIA') >= 0
    || indiceDePalabra(norm, 'INTERVENTORIAS') >= 0

  if (objetoIlegible(objeto)) {
    return {
      veredicto: 'por_verificar',
      familia: null,
      motivo: 'el objeto no dice de qué trata: hay que leer el pliego',
      es_interventoria,
      ilegible: true,
    }
  }

  // ── INTERVENTORÍA ANTES QUE LAS FAMILIAS ──
  //
  // Una interventoría de vías es interventoría, no obra de vías. Evaluar las
  // familias primero la descartaría por la obra que vigila, que es justo lo
  // contrario de lo que se decidió.
  if (es_interventoria) return { ...LIMPIO, es_interventoria: true }

  // ¿Alguna familia ajena, y cuál primero?
  let familia: FamiliaAjena | null = null
  let idxFamilia = -1
  for (const f of FAMILIAS_AJENAS) {
    const i = primerIndice(norm, f.terminos)
    if (i >= 0 && (idxFamilia < 0 || i < idxFamilia)) {
      familia = f
      idxFamilia = i
    }
  }
  if (familia === null) return LIMPIO

  const idxConector = primerIndice(norm, CONECTORES_SUBORDINANTES)
  const idxAncla = primerIndice(norm, ANCLAS_NEG)

  // 1. La familia viene después de un conector: va de paso.
  if (idxConector >= 0 && idxFamilia > idxConector) {
    return { ...LIMPIO, familia: familia.clave }
  }

  // 2. Un ancla del oficio ANTES de la familia: el trabajo es nuestro.
  if (idxAncla >= 0 && idxAncla < idxFamilia) {
    return { ...LIMPIO, familia: familia.clave }
  }

  // 3. Hay ancla, pero después. No alcanza para decidir.
  if (idxAncla >= 0) {
    return {
      veredicto: 'por_verificar',
      familia: familia.clave,
      motivo: `habla de ${familia.nombre} y también de una edificación: hay que leer el alcance`,
      es_interventoria: false,
      ilegible: false,
    }
  }

  // 4. La familia ajena es el sujeto.
  return {
    veredicto: 'fuera_por_objeto',
    familia: familia.clave,
    motivo: `fuera del alcance de NEG por objeto: ${familia.nombre}`,
    es_interventoria: false,
    ilegible: false,
  }
}

/** Todas las claves de familia, para inicializar conteos sin olvidar ninguna. */
export const CLAVES_FAMILIAS_AJENAS: readonly string[] =
  FAMILIAS_AJENAS.map(f => f.clave)
