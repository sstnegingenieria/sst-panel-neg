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
 * La excepción son las REGLAS DE ENTRADA (`delBuscador`): ahí la interventoría
 * de vías, agua, saneamiento o restauración ambiental sí sale, porque NEG no
 * persigue esas obras tampoco vigilándolas. Ver `obraAjenaVigilada`.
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
  /**
   * La familia dice QUÉ SE CONTRATA, no solo de qué se habla: nombrar un ancla
   * en el objeto no la vuelve duda ni la rescata. Solo un conector
   * («…de la sede, incluye poda») la deja pasar.
   */
  readonly sin_rescate?: boolean
  /**
   * Solo cuenta cuando ABRE el objeto: antes de ella no puede haber un verbo de
   * trabajo ni más de `PALABRAS_DE_CABECERA` palabras.
   */
  readonly solo_al_abrir?: boolean
  /**
   * Nunca descarta: lo que habría salido queda «por verificar». Y si el objeto
   * nombra además una familia que sí descarta, manda esa otra.
   */
  readonly solo_duda?: boolean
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
 * ── REGLAS DE ENTRADA ────────────────────────────────────────────────────
 *
 * Deciden lo que ENTRA hoy: la puerta del buscador y el radar. Nacieron en la
 * puerta, que no tiene código y solo lee el texto del listado, y pasaron al
 * radar después de medirlas sobre lo que ya había traído. El aviso sobre los
 * documentos que ya existen (`avisoPorObjeto`) no las usa.
 */
export const FAMILIAS_DEL_BUSCADOR: readonly FamiliaAjena[] = [
  {
    clave: 'vias',
    nombre: 'vías',
    terminos: [
      'ADECUACION VIAL', 'MEJORAMIENTO VIAL', 'MANTENIMIENTO VIAL',
      'CONSTRUCCION VIAL', 'REHABILITACION VIAL', 'CORREDOR VIAL',
      'CORREDORES VIALES', 'VIA QUE CONDUCE',
    ],
  },
  {
    clave: 'acueducto',
    nombre: 'acueducto',
    terminos: [
      'LINEA DE CONDUCCION', 'LINEAS DE CONDUCCION', 'TUBERIA IMPULSION',
      'TUBERIA DE IMPULSION',
    ],
  },
  {
    // Un canal de aguas lluvias puede ser de la cubierta de una sede.
    clave: 'aguas_lluvias',
    nombre: 'aguas lluvias',
    solo_duda: true,
    terminos: ['AGUAS LLUVIAS'],
  },
  {
    clave: 'alcantarillado',
    nombre: 'saneamiento',
    terminos: [
      'OBRAS DE SANEAMIENTO', 'SANEAMIENTO BASICO', 'ALIVIADEROS', 'INTERCEPTORES',
    ],
  },
  {
    clave: 'planta_tratamiento',
    nombre: 'plantas de tratamiento',
    terminos: [
      'SISTEMA DE TRATAMIENTO DE AGUA', 'TRATAMIENTO DE AGUA POTABLE',
      'SISTEMA DE AGUA POTABLE',
    ],
  },
  {
    clave: 'ecosistemas',
    nombre: 'restauración ambiental',
    // `RESTAURACION` a secas se llevaría la restauración de una fachada.
    terminos: [
      'ACCIONES DE RESTAURACION', 'RESTAURACION ECOLOGICA',
      'ECOSISTEMAS ESTRATEGICOS', 'REFORESTACION',
    ],
  },
  {
    // «Áreas intervenidas» es como lo nombra una corporación ambiental, pero
    // también lo dice cualquier obra: solo deja la duda.
    clave: 'areas_intervenidas',
    nombre: 'áreas intervenidas',
    solo_duda: true,
    terminos: ['AREAS INTERVENIDAS'],
  },
  {
    clave: 'armamento',
    nombre: 'armamento',
    // `ARMAS` queda fuera: «plaza de armas» es obra. Y solo cuenta al abrir:
    // el «Control de Armas y Municiones» es una dependencia que contrata redes.
    solo_al_abrir: true,
    terminos: ['ARMAMENTO', 'MUNICION', 'MUNICIONES'],
  },
  {
    clave: 'bienestar',
    nombre: 'actividades de bienestar',
    // «Construcción del centro de bienestar social» es obra: solo cuenta
    // cuando abre el objeto, sin un verbo de trabajo antes.
    sin_rescate: true,
    solo_al_abrir: true,
    terminos: [
      'BIENESTAR SOCIAL', 'ACTIVIDADES DE BIENESTAR', 'ACTIVIDAD DE BIENESTAR',
      'JORNADAS DE BIENESTAR',
    ],
  },
  {
    clave: 'servicios_personales',
    nombre: 'servicios de una persona',
    sin_rescate: true,
    solo_al_abrir: true,
    terminos: [
      'PRESTAR SERVICIOS PROFESIONALES', 'PRESTAR LOS SERVICIOS PROFESIONALES',
      'PRESTAR SUS SERVICIOS PROFESIONALES', 'PRESTACION DE SERVICIOS PROFESIONALES',
      'PRESTACION DE SERVICIOS DE APOYO', 'PRESTAR SERVICIOS DE APOYO',
      'PRESTAR LOS SERVICIOS DE APOYO',
    ],
  },
  {
    clave: 'interadministrativo',
    nombre: 'contrato interadministrativo',
    sin_rescate: true,
    solo_al_abrir: true,
    terminos: ['CONTRATO INTERADMINISTRATIVO', 'CONVENIO INTERADMINISTRATIVO'],
  },
  {
    clave: 'compras',
    nombre: 'compra de materiales o equipos',
    // Para el mantenimiento de lo que sea: quien compra no contrata la obra.
    sin_rescate: true,
    solo_al_abrir: true,
    terminos: [
      'SUMINISTRO DE MATERIALES', 'SUMINISTRO DE ELEMENTOS', 'SUMINISTRO DE INSUMOS',
      'SUMINISTRO DE FERRETERIA', 'SUMINISTRO DE REPUESTOS', 'SUMINISTRO DE EQUIPOS',
      'ADQUISICION DE MATERIALES', 'ADQUISICION DE ELEMENTOS',
      'ADQUISICION DE EQUIPOS', 'ADQUISICION EN EQUIPOS',
      'COMPRA DE MATERIALES', 'COMPRA DE EQUIPOS',
      'COMPRAVENTA DE MATERIALES', 'COMPRAVENTA DE EQUIPOS', 'COMPRAVENTA EQUIPOS',
    ],
  },
  {
    clave: 'sonido',
    nombre: 'equipos de sonido',
    sin_rescate: true,
    terminos: ['SISTEMA DE SONIDO', 'SISTEMAS DE SONIDO', 'EQUIPOS DE SONIDO'],
  },
  {
    clave: 'radios',
    nombre: 'radios de comunicación',
    terminos: [
      'EQUIPOS DE RADIO COMUNICACION', 'EQUIPOS DE RADIOCOMUNICACION',
      'RADIOS DE COMUNICACION', 'RADIOS PORTATILES',
    ],
  },
  {
    clave: 'jardines',
    nombre: 'jardinería y poda',
    sin_rescate: true,
    terminos: ['PODA', 'JARDINERIA', 'CORTE DE CESPED'],
  },
  {
    clave: 'equipos_menores',
    nombre: 'guadañas y motosierras',
    sin_rescate: true,
    terminos: ['GUADANA', 'GUADANAS', 'MOTOSIERRA', 'MOTOSIERRAS'],
  },
]

/**
 * ── INTERVENTORÍA DE UNA OBRA QUE NEG NO PERSIGUE ────────────────────────
 *
 * Reglas de entrada: la interventoría sigue la suerte de la obra que vigila
 * cuando esa obra es de vías, agua, saneamiento o restauración ambiental.
 */
const FAMILIAS_QUE_ARRASTRAN_INTERVENTORIA: readonly string[] = [
  'vias', 'acueducto', 'alcantarillado', 'planta_tratamiento', 'ecosistemas',
] as const

/** Cómo se nombra una obra vial sin decir «vía». Solo junto a interventoría. */
const VIAL_DE_INTERVENTORIA: readonly string[] = [
  'RED VIAL', 'INSTITUTO NACIONAL DE VIAS', 'INVIAS', 'SEGUNDA CALZADA',
  'DOBLE CALZADA', 'CALZADA EXISTENTE', 'TRANSITABILIDAD',
] as const

/**
 * «Ruta 7007», «vías 8004A» (código de vía nacional) y «variante … K0+000»
 * (abscisado). Ni «ruta», ni «variante», ni «corredor» solos dicen nada.
 */
const CODIGO_DE_VIA = / (?:RUTAS?|VIAS?) \d{4}[A-Z]?(?= |$)| VARIANTE (?:\S+ ){0,8}K\d+ \d{3}(?= |$)/

/** Quien contrata es el Instituto Nacional de Vías. */
const ENTIDAD_VIAL: readonly string[] = [
  'INVIAS', 'INSTITUTO NACIONAL DE VIAS',
] as const

/**
 * Lo que vuelve nuestra una obra junto a una vía: se ilumina un viaducto o se
 * hace el alumbrado de un corredor. Cuenta cuando va ANTES de lo vial.
 */
const ALUMBRADO: readonly string[] = [
  'ALUMBRADO', 'ILUMINACION',
] as const

const OFICIO_EN_INTERVENTORIA: readonly string[] = [
  ...ALUMBRADO, 'ELECTRICA', 'ELECTRICAS', 'ELECTRICO', 'ELECTRICOS',
  'SUBESTACION', 'SUBESTACIONES', 'FIBRA OPTICA',
  'SEDE', 'SEDES', 'EDIFICIO', 'EDIFICIOS', 'EDIFICACION', 'EDIFICACIONES',
  'ANDEN', 'ANDENES', 'ESPACIO PUBLICO',
] as const

/** La familia ajena de la obra vigilada y dónde aparece, o `null`. */
function obraAjenaVigilada(
  norm: string, familias: readonly FamiliaAjena[], entidad: string,
): FamiliaAjena | null {
  let familia: FamiliaAjena | null = null
  let idx = -1
  const anotar = (f: FamiliaAjena, i: number) => {
    if (i >= 0 && (idx < 0 || i < idx)) { familia = f; idx = i }
  }
  for (const f of familias) {
    if (!FAMILIAS_QUE_ARRASTRAN_INTERVENTORIA.includes(f.clave)) continue
    anotar(f, primerIndice(norm, f.terminos))
  }
  const vias = familias.find(f => f.clave === 'vias') as FamiliaAjena
  anotar(vias, primerIndice(norm, VIAL_DE_INTERVENTORIA))
  anotar(vias, ` ${norm} `.search(CODIGO_DE_VIA))
  // Por la entidad solo cuando el objeto no dijo nada: no tiene posición.
  if (familia === null
      && primerIndice(normalizarObjeto(entidad), ENTIDAD_VIAL) >= 0) {
    familia = vias
    idx = Number.POSITIVE_INFINITY
  }
  if (familia === null) return null
  const nuestro = primerIndice(norm, OFICIO_EN_INTERVENTORIA)
  return nuestro >= 0 && nuestro < idx ? null : familia
}

/**
 * ANCLAS DEL OFICIO DE NEG — EN DOS CLASES
 *
 * Sustantivos que dicen que el trabajo es sobre una EDIFICACIÓN o una
 * ESTRUCTURA nuestra. No son el léxico de NEG (ese dice qué se HACE:
 * mantenimiento, adecuación, impermeabilización); estas dicen SOBRE QUÉ.
 *
 * Su único papel es resolver la posición frente a una familia ajena. Un ancla
 * por sí sola no mete a nadie: si no hay familia ajena, el filtro no opina.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * POR QUÉ DOS CLASES (medición del 27-dic-2026)
 * ──────────────────────────────────────────────────────────────────────────
 *
 * «Ascensores de las SEDES de la Presidencia», «extintores PARA LA SEDE
 * administrativa», «aires acondicionados INSTALADOS EN LA CASA»: el edificio
 * aparece, pero solo para decir DÓNDE está el equipo. El trabajo sigue siendo
 * el ascensor y el extintor. De los 19 «por verificar» que dejó la primera
 * medición, 15 eran exactamente esto — el cajón de la duda se llenó de casos
 * que no tenían ninguna duda.
 *
 * Una torre, una subestación, una cubierta o un UPS, en cambio, no son el
 * lugar de nada: son cosas que NEG interviene. «Obras para la adecuación del
 * ascensor en la TORRE DE CONTROL del aeropuerto» sí merece que alguien lea
 * el alcance.
 *
 * De ahí la regla: una EDIFICACIÓN nombrada DESPUÉS de la familia ajena es el
 * lugar y no rescata; un ancla de OBRA después de la familia deja la duda
 * viva. Antes de la familia, las dos valen igual (el trabajo es nuestro y lo
 * ajeno se nombra aguas abajo).
 *
 * `INSTALACION` en SINGULAR salió de la lista: no dice que el trabajo sea
 * nuestro. «Instalación de redes de acueducto» es acueducto, y con esa palabra
 * como ancla entraban dos procesos que no son de NEG (una red de acueducto en
 * Belén de Bajirá y un suministro de asfalto para la malla vial de Bogotá).
 * Queda `INSTALACIONES`, que sí nombra las instalaciones de un inmueble.
 */
export const ANCLAS_EDIFICACION: readonly string[] = [
  'SEDE', 'SEDES', 'EDIFICIO', 'EDIFICIOS', 'EDIFICACION', 'EDIFICACIONES',
  'INSTALACIONES', 'PLANTA FISICA', 'AULA', 'AULAS',
] as const

/**
 * ANCLAS DE OBRA: la estructura o el sistema SOBRE EL QUE se trabaja.
 *
 * Una torre, una subestación, una cubierta o un UPS no son «el lugar donde
 * está el ascensor»: son cosas que NEG interviene. Por eso, nombradas después
 * de una familia ajena, dejan la duda viva en vez de cerrarla.
 */
export const ANCLAS_OBRA: readonly string[] = [
  // `LOCATIVA`/`LOCATIVAS` va acá y no arriba a propósito: «mejoras
  // locativas» nombra una INTERVENCIÓN, no un sitio.
  'LOCATIVA', 'LOCATIVAS',
  // Pedidas por la medición contra el radar vivo: «MEJORAMIENTO Y ADECUACIÓN
  // DE LA INFRAESTRUCTURA FÍSICA, ELÉCTRICA, FIBRA ÓPTICA Y CLIMATIZACIÓN DEL
  // DATA CENTER» salía excluido ENTERO por la última palabra de una lista que
  // empieza por lo más nuestro que hay.
  // El PLURAL lo destapó la medición del 27-dic-2026: «ADECUACIÓN INTEGRAL DE
  // INFRAESTRUCTURAS FÍSICAS, DOTACIÓN E INSTALACIÓN DE MOBILIARIO» ($717
  // millones en Soacha) salía por los muebles porque el ancla estaba en
  // singular. Un ancla que solo existe en una de sus dos formas es un error,
  // no un criterio.
  'INFRAESTRUCTURA FISICA', 'INFRAESTRUCTURAS FISICAS',
  'INFRAESTRUCTURA ELECTRICA', 'INFRAESTRUCTURAS ELECTRICAS', 'RED ELECTRICA',
  'REDES ELECTRICAS', 'FIBRA OPTICA', 'UPS', 'PLANTA ELECTRICA',
  'CUBIERTA', 'CUBIERTAS', 'FACHADA', 'FACHADAS',
  'ANDEN', 'ANDENES', 'SARDINEL', 'SARDINELES', 'BORDILLO', 'BORDILLOS',
  'TORRE', 'TORRES', 'SUBESTACION', 'SUBESTACIONES',
  'BATERIA SANITARIA', 'BATERIAS SANITARIAS',
  'UNIDAD SANITARIA', 'UNIDADES SANITARIAS',
] as const

/** Las dos clases juntas, para cuando solo importa que haya ancla. */
export const ANCLAS_NEG: readonly string[] = [
  ...ANCLAS_EDIFICACION, ...ANCLAS_OBRA,
] as const

/**
 * INSTALACIONES TECNOLÓGICAS
 *
 * Un datacenter, un centro de cómputo o un centro de datos **como
 * instalación** es trabajo de NEG: eléctrico, climatización, UPS, obra civil
 * del cuarto. Equipos sueltos de cómputo no — esos sí salen.
 *
 * Por eso esta lista no mete a nadie: solo impide que el objeto salga DIRECTO.
 * Lo más lejos que llega un objeto que la nombra es «por verificar».
 *
 * ⚠ NO EN UNA COMPRA DE REPUESTOS O EQUIPOS (corrección del 27-dic-2026).
 * La instalación cuenta cuando es el SUJETO DEL TRABAJO, no cuando aparece como
 * destino de una compra: «ADQUISICIÓN DE REPUESTOS Y ACCESORIOS PARA EQUIPOS DE
 * CÓMPUTO E INFRAESTRUCTURA TECNOLÓGICA» son equipos sueltos, que sí salen, y
 * estuvo pidiendo lectura por tener la palabra al final.
 *
 * Lo que separa los dos casos es el VERBO, no la posición. Se probó con la
 * posición —exigir que la instalación se nombrara antes de la familia— y
 * descartaba un caso real del Radar vivo: «mantenimiento preventivo y
 * correctivo … para el aire acondicionado instalado en el Centro de Cómputo»,
 * que es exactamente el trabajo de NEG. Ahí el centro de cómputo va al final y
 * el objeto igual es un trabajo sobre él. Ver `esSoloUnaCompra`.
 */
export const INSTALACIONES_TECNOLOGICAS: readonly string[] = [
  'DATACENTER', 'DATA CENTER', 'CENTRO DE COMPUTO', 'CENTROS DE COMPUTO',
  'CENTRO DE DATOS', 'CENTROS DE DATOS',
  'CENTRO DE CABLEADO', 'CENTROS DE CABLEADO',
  // La infraestructura TECNOLÓGICA sigue esta misma regla, no la de la
  // apertura de obra: es un cuarto de equipos, y el trabajo de NEG ahí es
  // eléctrico, de climatización y de obra civil. Nunca sale directo.
  'INFRAESTRUCTURA TECNOLOGICA', 'INFRAESTRUCTURAS TECNOLOGICAS',
] as const

/**
 * LA APERTURA DE OBRA: con qué EMPIEZA el objeto
 *
 * «REALIZAR LA ADECUACIÓN, MEJORAMIENTO DE INFRAESTRUCTURA, ENTREGA E
 * INSTALACIÓN DE MOBILIARIO PARA LAS NUEVAS SEDES»: NEG participó en ese
 * proceso. Salía FUERA por los muebles, y era un error de los caros — el
 * trabajo principal son las dos primeras palabras.
 *
 * El criterio es la POSICIÓN: cuando el objeto ABRE con una intervención de
 * NEG sobre infraestructura y la familia ajena aparece después, hay suficiente
 * duda para que alguien lea el alcance. No entra directo —la lista de muebles
 * puede ser el grueso del contrato— pero tampoco se descarta solo.
 *
 * `INFRAESTRUCTURA` a secas NO se vuelve ancla (una decisión explícita del
 * 27-dic-2026): fuera de esta apertura la palabra no rescata nada. Y la
 * apertura tampoco rescata cuando la infraestructura es de las que NEG no
 * persigue —vial, acueducto, alcantarillado, agua potable—: ahí la palabra
 * «mejoramiento» no cambia de qué trata la obra.
 */
export const APERTURAS_DE_OBRA: readonly string[] = [
  'ADECUACION', 'ADECUACIONES', 'MEJORAMIENTO', 'MEJORAMIENTOS',
  'MANTENIMIENTO', 'MANTENIMIENTOS', 'CONSTRUCCION', 'CONSTRUCCIONES',
] as const

/** El sustantivo que la apertura tiene que tocar para que cuente. */
const INFRAESTRUCTURA: readonly string[] = [
  'INFRAESTRUCTURA', 'INFRAESTRUCTURAS',
] as const

/**
 * Infraestructuras que NEG no persigue. Nombradas junto a la apertura, el
 * objeto sale igual: lo que decide es de qué es la obra, no el verbo.
 */
const INFRAESTRUCTURA_AJENA: readonly string[] = [
  'VIAL', 'VIALES', 'ACUEDUCTO', 'ACUEDUCTOS', 'ALCANTARILLADO',
  'ALCANTARILLADOS', 'AGUA POTABLE',
] as const

/**
 * Cuántas palabras cuentan como «el principio» del objeto. Tres de cada cuatro
 * objetos abren con un verbo de trámite («REALIZAR LA…», «CONTRATAR EL
 * SERVICIO DE…») antes de decir qué se hace; con menos margen la regla no
 * reconocería el caso que vino a resolver, y con mucho más dejaría de ser una
 * regla de apertura.
 */
const PALABRAS_DE_APERTURA = 8

/**
 * Verbos que hacen de un objeto UNA COMPRA y nada más.
 *
 * Se usan en negativo: un objeto que solo compra no «trabaja sobre» la
 * instalación que nombra, aunque la nombre. `DOTACION` entra porque es como se
 * llama la compra de mobiliario y equipo en medio país.
 */
const VERBOS_DE_COMPRA: readonly string[] = [
  'ADQUISICION', 'ADQUISICIONES', 'ADQUIRIR', 'COMPRA', 'COMPRAS', 'COMPRAR',
  'SUMINISTRO', 'SUMINISTROS', 'SUMINISTRAR', 'DOTACION', 'DOTACIONES',
] as const

/**
 * Verbos de trabajo sobre algo que ya existe. Basta UNO para que el objeto deje
 * de ser «solo una compra»: un suministro CON instalación o mantenimiento es un
 * trabajo, y quien lo lea decide.
 */
const VERBOS_DE_TRABAJO: readonly string[] = [
  'MANTENIMIENTO', 'MANTENIMIENTOS', 'ADECUACION', 'ADECUACIONES',
  'MEJORAMIENTO', 'MEJORAMIENTOS', 'CONSTRUCCION', 'CONSTRUCCIONES',
  'INSTALACION', 'INSTALACIONES', 'REPARACION', 'REPARACIONES',
  'MODERNIZACION', 'REMODELACION', 'REPOTENCIACION', 'MONTAJE', 'MONTAJES',
  'OBRA', 'OBRAS', 'INTERVENTORIA',
] as const

/**
 * El objeto COMPRA y no hace nada más. Es la frontera entre «equipos sueltos»
 * —que salen, aunque el destino sea un centro de cómputo— y «trabajo sobre una
 * instalación tecnológica», que pide lectura.
 */
export function esSoloUnaCompra(norm: string): boolean {
  return primerIndice(norm, VERBOS_DE_COMPRA) >= 0
    && primerIndice(norm, VERBOS_DE_TRABAJO) < 0
}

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

/**
 * «TORRE B», «TORRE 2»: una torre con nombre de ALA es parte de un edificio.
 *
 * `TORRE` vive entre las anclas de OBRA porque una torre de
 * telecomunicaciones o la torre de control de un aeropuerto son estructuras
 * que NEG interviene. Pero «los ascensores de la TORRE B» nombra un ala de
 * una sede: el mismo falso positivo que en su día obligó a sacar `TORRE` del
 * léxico de NEG («una torre es un edificio tan a menudo como una
 * estructura»). La letra o el número sueltos al lado son la señal: un ala se
 * numera, una torre de control se describe.
 */
function indiceTorreDeAla(norm: string, desde: number): number {
  const re = / TORRE (?:[A-Z]|\d{1,2})(?= |$)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(` ${norm} `)) !== null) {
    if (m.index > desde) return m.index
  }
  return -1
}

/** El menor índice entre varias frases que esté DESPUÉS de `desde`, o -1. */
function primerIndiceDespues(
  norm: string, frases: readonly string[], desde: number,
): number {
  // Barre apariciones sucesivas: la primera de la frase puede estar antes de
  // `desde` y una segunda después («…SEDE … ascensores … SEDE administrativa»).
  let menor = -1
  const con = ` ${norm} `
  for (const f of frases) {
    let i = con.indexOf(` ${f} `)
    while (i >= 0) {
      if (i > desde && (menor < 0 || i < menor)) { menor = i; break }
      i = con.indexOf(` ${f} `, i + 1)
    }
  }
  return menor
}

/**
 * Número de palabra (1 = la primera) donde empieza `indice`, medido sobre el
 * mismo texto con espacios en los extremos que usan los índices de arriba.
 */
function numeroDePalabra(norm: string, indice: number): number {
  if (indice < 0) return -1
  return ` ${norm} `.slice(0, indice + 1).split(' ').filter(t => t !== '').length + 1
}

/** Cuántas palabras después del sustantivo cuentan como su calificativo. */
const PALABRAS_DEL_CALIFICATIVO = 4

/**
 * ¿El objeto ABRE con una intervención de NEG sobre infraestructura, y la
 * familia ajena viene después? Ver el bloque de `APERTURAS_DE_OBRA`.
 */
function abreConObraDeInfraestructura(norm: string, idxFamilia: number): boolean {
  const idxVerbo = primerIndice(norm, APERTURAS_DE_OBRA)
  if (idxVerbo < 0 || numeroDePalabra(norm, idxVerbo) > PALABRAS_DE_APERTURA) return false

  // El sustantivo tiene que venir después del verbo y antes de lo ajeno: «…
  // mejoramiento de INFRAESTRUCTURA … mobiliario», no al revés.
  const idxInfra = primerIndiceDespues(norm, INFRAESTRUCTURA, idxVerbo)
  if (idxInfra < 0 || idxInfra > idxFamilia) return false

  // ¿De QUÉ infraestructura habla? Dos formas de que sea ajena: pegada al
  // sustantivo («infraestructura VIAL», «infraestructura DE AGUA POTABLE») o
  // nombrada en la apertura misma, antes de la familia que se está juzgando
  // —ahí la familia ajena ES el acueducto y el `<=` lo incluye a propósito—.
  const idxCerca = primerIndiceDespues(norm, INFRAESTRUCTURA_AJENA, idxInfra)
  if (idxCerca >= 0
      && numeroDePalabra(norm, idxCerca) - numeroDePalabra(norm, idxInfra)
         <= PALABRAS_DEL_CALIFICATIVO) {
    return false
  }
  const idxAjena = primerIndice(norm, INFRAESTRUCTURA_AJENA)
  return !(idxAjena >= 0 && idxAjena <= idxFamilia)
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

/** Hasta qué palabra se considera que una frase todavía «abre» el objeto. */
const PALABRAS_DE_CABECERA = 20

/** Con esto, la compra incluye ponerla a funcionar: ya es un trabajo que se lee. */
const COMPRA_CON_OBRA: readonly string[] = [
  'E INSTALACION', 'E INSTALAR', 'Y MONTAJE', 'MANO DE OBRA', 'Y OBRAS',
] as const

/** Comprar repuestos Y prestar el mantenimiento no es solo una compra. */
const REPUESTOS_CON_SERVICIO: readonly string[] = [
  'REPUESTOS Y MANTENIMIENTO', 'Y MANTENIMIENTO PREVENTIVO',
  'Y SERVICIO DE MANTENIMIENTO', 'Y EL SERVICIO DE MANTENIMIENTO',
  'Y PRESTACION DEL SERVICIO DE MANTENIMIENTO',
  'Y PRESTACION DE SERVICIOS DE MANTENIMIENTO',
] as const

/** Verbos de trabajo que, antes de la frase, le quitan el papel de apertura. */
const TRABAJO_ANTES: readonly string[] = VERBOS_DE_TRABAJO.filter(
  v => v !== 'OBRA' && v !== 'OBRAS')

/** El índice de la familia en el objeto, o -1 si no cuenta. */
function indiceDeFamilia(norm: string, f: FamiliaAjena): number {
  const i = primerIndice(norm, f.terminos)
  if (i < 0 || f.solo_al_abrir !== true) return i
  if (numeroDePalabra(norm, i) > PALABRAS_DE_CABECERA) return -1
  const trabajo = primerIndice(norm, TRABAJO_ANTES)
  return trabajo >= 0 && trabajo < i ? -1 : i
}

/**
 * Vivienda: está preguntado si NEG la persigue. Mientras no haya respuesta, la
 * mira una persona.
 */
const VIVIENDA: readonly string[] = ['VIVIENDA', 'VIVIENDAS'] as const

/**
 * La vivienda es el objeto, y no una más de las cosas que hay que mantener:
 * «instalaciones policiales, viviendas fiscales y demás» no es vivienda.
 */
function indiceViviendaComoObjeto(norm: string): number {
  const i = primerIndice(norm, VIVIENDA)
  if (i < 0) return -1
  const edificio = primerIndice(norm, ANCLAS_EDIFICACION)
  return edificio >= 0 && edificio < i ? -1 : i
}

/**
 * Lee el objeto y dice qué hacer con él. Función PURA: mismo texto, misma
 * respuesta, sin fecha, sin configuración y sin red.
 */
export function leerObjeto(
  objeto: string | null | undefined,
  /**
   * `delBuscador`: suma las reglas de entrada (puerta del buscador y radar).
   * `entidad`: quién contrata; solo se mira en la interventoría.
   */
  { delBuscador = false, entidad = '' }:
    { delBuscador?: boolean, entidad?: string } = {},
): LecturaObjeto {
  const familias = delBuscador
    ? [...FAMILIAS_AJENAS, ...FAMILIAS_DEL_BUSCADOR] : FAMILIAS_AJENAS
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
  if (es_interventoria) {
    // Salvo la que vigila una obra que NEG no persigue (reglas de entrada).
    const ajena = delBuscador
      ? obraAjenaVigilada(norm, familias, entidad) : null
    if (ajena !== null) {
      return {
        veredicto: 'fuera_por_objeto',
        familia: ajena.clave,
        motivo: `interventoría de una obra fuera del alcance de NEG: ${ajena.nombre}`,
        es_interventoria: true,
        ilegible: false,
      }
    }
    return { ...LIMPIO, es_interventoria: true }
  }

  // ¿Alguna familia ajena, y cuál primero?
  let familia: FamiliaAjena | null = null
  let idxFamilia = -1
  for (const f of familias) {
    const i = indiceDeFamilia(norm, f)
    if (i < 0) continue
    // Una familia que solo deja la duda cede ante cualquiera que sí decide.
    const manda = familia === null
      || (familia.solo_duda === true && f.solo_duda !== true)
      || (familia.solo_duda === f.solo_duda && i < idxFamilia)
    if (manda) {
      familia = f
      idxFamilia = i
    }
  }

  // La vivienda, cuando es el objeto, la mira una persona aunque después se
  // nombre algo ajeno («mejoramiento de vivienda… saneamiento básico»).
  const idxVivienda = delBuscador ? indiceViviendaComoObjeto(norm) : -1
  if (idxVivienda >= 0 && (familia === null || idxVivienda < idxFamilia)) {
    return {
      veredicto: 'por_verificar',
      familia: familia?.clave ?? null,
      motivo: 'es vivienda: está por definir si NEG la persigue',
      es_interventoria: false,
      ilegible: false,
    }
  }
  if (familia === null) return LIMPIO

  // El alumbrado de un corredor vial es alumbrado, no vía.
  if (delBuscador && familia.clave === 'vias') {
    const idxLuz = primerIndice(norm, ALUMBRADO)
    if (idxLuz >= 0 && idxLuz < idxFamilia) {
      return { ...LIMPIO, familia: familia.clave }
    }
  }

  const idxConector = primerIndice(norm, CONECTORES_SUBORDINANTES)
  const idxAncla = primerIndice(norm, ANCLAS_NEG)

  // 1. La familia viene DESPUÉS de un conector Y lo que el conector subordina
  //    cuelga de un trabajo nuestro: va de paso.
  //
  //    El ancla antes del conector es lo que hace honesta esta regla. Sin ella
  //    bastaba un «y demás» o un «incluido» en cualquier parte de la frase
  //    para rescatar una obra entera que no es nuestra: «obras para la
  //    instalación de nuevas redes hidráulicas Y DEMÁS obras complementarias
  //    del sistema de ACUEDUCTO» entraba, y es una red de acueducto. El
  //    conector solo rescata lo que viene después de él cuando lo que viene
  //    ANTES ya era de NEG — «adecuación del EDIFICIO, incluye ascensor».
  if (idxConector >= 0 && idxFamilia > idxConector
      && idxAncla >= 0 && idxAncla < idxConector) {
    return { ...LIMPIO, familia: familia.clave }
  }

  // 1.b La familia dice qué se contrata: el resto del objeto no la cambia.
  if (familia.sin_rescate === true) {
    const esCompra = familia.clave === 'compras'
    const conObra = esCompra && primerIndice(norm, COMPRA_CON_OBRA) >= 0
    const conServicio = esCompra && delBuscador
      && indiceDePalabra(norm, 'REPUESTOS') >= 0
      && primerIndice(norm, REPUESTOS_CON_SERVICIO) >= 0
    return {
      veredicto: conObra || conServicio ? 'por_verificar' : 'fuera_por_objeto',
      familia: familia.clave,
      motivo: conObra
        ? `es ${familia.nombre} con instalación u obra: hay que leer el alcance`
        : conServicio
          ? 'compra repuestos y además presta el mantenimiento: hay que leer el alcance'
          : `fuera del alcance de NEG por objeto: ${familia.nombre}`,
      es_interventoria: false,
      ilegible: false,
    }
  }

  // 2. Un ancla del oficio ANTES de la familia: el trabajo es nuestro.
  if (idxAncla >= 0 && idxAncla < idxFamilia) {
    return { ...LIMPIO, familia: familia.clave }
  }

  // 3. Hay ancla, pero DESPUÉS de la familia. Acá decide la CLASE del ancla.
  //
  //    Una edificación nombrada después es el LUGAR donde está el equipo
  //    («ascensores de las sedes»): no rescata, y además cierra el caso — el
  //    sujeto de la frase es la familia ajena. Y cierra incluso si también
  //    aparece un ancla de obra, porque la edificación es la que explica por
  //    qué se nombra («ascensores ubicados en la TORRE B de la SEDE
  //    principal» es un servicio de ascensores, no una obra en una torre).
  const idxSede = primerIndiceDespues(norm, ANCLAS_EDIFICACION, idxFamilia)
  const idxAla = indiceTorreDeAla(norm, idxFamilia)
  const idxEdificacion = idxSede >= 0 && idxAla >= 0
    ? Math.min(idxSede, idxAla)
    : Math.max(idxSede, idxAla)
  const idxObra = primerIndiceDespues(norm, ANCLAS_OBRA, idxFamilia)

  if (idxEdificacion < 0 && idxObra >= 0) {
    return {
      veredicto: 'por_verificar',
      familia: familia.clave,
      motivo: `habla de ${familia.nombre} y también de una estructura que NEG sí interviene: hay que leer el alcance`,
      es_interventoria: false,
      ilegible: false,
    }
  }

  // 4. La familia ajena es el sujeto. Última parada: un datacenter o un centro
  //    de cómputo NOMBRADO COMO INSTALACIÓN nunca sale directo — NEG trabaja
  //    ahí (eléctrico, climatización, UPS, obra del cuarto). Equipos sueltos
  //    de cómputo sí salen: para eso la frase tiene que nombrar el centro.
  if (primerIndice(norm, INSTALACIONES_TECNOLOGICAS) >= 0 && !esSoloUnaCompra(norm)) {
    return {
      veredicto: 'por_verificar',
      familia: familia.clave,
      motivo: 'nombra un centro de cómputo o datacenter como instalación: NEG sí trabaja ahí, hay que leer el alcance',
      es_interventoria: false,
      ilegible: false,
    }
  }

  // 5. Y la última: el objeto ABRE con obra de NEG sobre infraestructura y lo
  //    ajeno vino después. El trabajo principal está en las primeras palabras.
  if (abreConObraDeInfraestructura(norm, idxFamilia)) {
    return {
      veredicto: 'por_verificar',
      familia: familia.clave,
      motivo: `empieza por obra de infraestructura y después habla de ${familia.nombre}: hay que leer el alcance`,
      es_interventoria: false,
      ilegible: false,
    }
  }

  if (familia.solo_duda === true) {
    return {
      veredicto: 'por_verificar',
      familia: familia.clave,
      motivo: `habla de ${familia.nombre}: hay que leer el alcance`,
      es_interventoria: false,
      ilegible: false,
    }
  }

  return {
    veredicto: 'fuera_por_objeto',
    familia: familia.clave,
    motivo: `fuera del alcance de NEG por objeto: ${familia.nombre}`,
    es_interventoria: false,
    ilegible: false,
  }
}

/**
 * ── AVISO «POSIBLE FUERA DE OFICIO» (C del 27-dic-2026) ──────────────────
 *
 * El criterio del filtro cambió DESPUÉS de que el Radar ya hubiera traído
 * cientos de procesos, y 36 de los vivos no habrían nacido con el criterio
 * nuevo. La pregunta era qué hacer con ellos.
 *
 * NO se escribe en los documentos. Ni el estado, ni la admisión, ni la
 * asignación se tocan: el filtro decide qué NACE, y reescribir hacia atrás
 * lo ya decidido por una persona sería sobreescribir una decisión humana con
 * un criterio que no existía cuando la tomó.
 *
 * Lo que sí se puede hacer es avisarlo AL LEER, igual que el aviso de
 * limitación a MiPymes: derivado del `objeto` que ya está en el documento,
 * calculado en pantalla, sin guardar nada y sin documentos que migrar. Si el
 * proceso de verdad no es de NEG, quien lo mira lo descarta con ese motivo —
 * y ahí sí queda una decisión, tomada por una persona.
 *
 * Devuelve la frase, o `null` cuando no hay nada que avisar. La pantalla
 * decide DÓNDE mostrarla y, sobre todo, en cuáles: solo en los vivos. Un
 * proceso cerrado o descartado ya no se puede descartar, así que el aviso
 * ahí sería ruido sobre historia.
 *
 * Hay DOS frases, porque son dos cosas distintas:
 *
 *  - `fuera_por_objeto`: con el criterio de hoy no habría nacido. La frase
 *    nombra el descarte, porque eso es lo que correspondería hacer.
 *  - `por_verificar`: no es sospecha de estar fuera, es una duda que pide leer
 *    el alcance. Avisarla con la frase del descarte sería empujar a descartar
 *    lo que justamente hay que mirar.
 *
 * Un objeto ilegible no deja aviso: no hay familia que nombrar, y «revisa el
 * alcance» sin decir qué revisar no ayuda a nadie.
 */
export function avisoPorObjeto(objeto: string | null | undefined): string | null {
  const lectura = leerObjeto(objeto)
  if (lectura.familia === null) return null
  const familia = FAMILIAS_AJENAS.find(f => f.clave === lectura.familia)
  const nombre = familia?.nombre ?? lectura.familia
  if (lectura.veredicto === 'fuera_por_objeto') {
    return `Posible fuera de oficio: ${nombre}. `
      + 'Si no es de NEG, descártalo con ese motivo'
  }
  if (lectura.veredicto === 'por_verificar') {
    return `Revisa el alcance: menciona ${nombre}`
  }
  return null
}

// ───────────────────────────────────────────────────────────────────────────
// OBRA QUE NO SE BOTA POR EL CÓDIGO
// ───────────────────────────────────────────────────────────────────────────
//
// El código UNSPSC lo escoge la entidad, y escoge mal con frecuencia: una torre
// de comunicaciones de la Policía salió como `22101500` (maquinaria) y una sala
// educativa como `86141700`. Un código ajeno no basta para botar un proceso
// cuyo objeto dice que es obra sobre una edificación o sobre una torre o
// estación de telecomunicaciones: esos van a «Por verificar».
//
// Esto NO saca a nadie: solo se consulta cuando el proceso iba a caerse por
// código, y el filtro por objeto de arriba sigue mandando.

const VERBOS_DE_OBRA: readonly string[] = [
  'CONSTRUIR', 'CONSTRUCCION', 'CONSTRUCCIONES', 'ADECUAR', 'ADECUACION',
  'ADECUACIONES', 'MEJORAR', 'MEJORAMIENTO', 'MEJORAMIENTOS', 'MANTENER',
  'MANTENIMIENTO', 'MANTENIMIENTOS', 'REPARAR', 'REPARACION', 'REPARACIONES',
] as const

/** Fórmulas de pago: van antes del verbo y no cuentan para «empieza por». */
const FORMULAS_DE_PAGO: readonly string[] = [
  'A PRECIOS UNITARIOS FIJOS SIN FORMULA DE REAJUSTE',
  'A PRECIOS UNITARIOS SIN FORMULA DE REAJUSTE',
  'A PRECIO GLOBAL FIJO SIN FORMULA DE REAJUSTE',
  'POR EL SISTEMA DE PRECIOS UNITARIOS FIJOS',
  'POR EL SISTEMA DE PRECIOS UNITARIOS',
  'A PRECIOS UNITARIOS FIJOS', 'A PRECIOS UNITARIOS', 'A PRECIO GLOBAL FIJO',
  'A TODO COSTO',
] as const

/** Lo que se contrata son personas, no una obra. */
const APOYO_DE_PERSONAS: readonly string[] = [
  'SERVICIOS PROFESIONALES', 'APOYO A LA GESTION', 'APOYO ASISTENCIAL',
  'APOYO TECNICO', 'INTERVENTORIA',
] as const

/** Lo que hace que un objeto sea una edificación (o una parte de ella). */
const NOMBRES_DE_EDIFICACION: readonly string[] = [
  'SEDE', 'SEDES', 'EDIFICIO', 'EDIFICIOS', 'EDIFICACION', 'EDIFICACIONES',
  'INMUEBLE', 'INMUEBLES', 'INSTALACIONES', 'DEPENDENCIAS', 'PLANTA FISICA',
  'PISO', 'PISOS', 'TECHO', 'TECHOS', 'MUROS', 'GRADAS', 'MADERAMEN',
  'PLANTAS FISICAS', 'INFRAESTRUCTURA FISICA', 'INFRAESTRUCTURAS FISICAS',
  'INFRAESTRUCTURA EDUCATIVA', 'INFRAESTRUCTURA HOSPITALARIA',
  'INFRAESTRUCTURA CULTURAL', 'AULA', 'AULAS', 'SALA', 'SALAS', 'SALON',
  'SALONES', 'OFICINA', 'OFICINAS', 'AUDITORIO', 'COMEDOR', 'COMEDORES',
  'RESTAURANTE ESCOLAR', 'RESTAURANTES ESCOLARES', 'COLEGIO', 'COLEGIOS',
  'ESCUELA', 'ESCUELAS', 'INSTITUCION EDUCATIVA', 'INSTITUCIONES EDUCATIVAS',
  'IE', 'IED', 'I E', 'I E D', 'JARDIN INFANTIL', 'BIBLIOTECA', 'HOSPITAL',
  'PUESTO DE SALUD', 'CENTRO DE SALUD', 'CENTRO DE VIDA', 'CENTRO VIDA',
  'CENTRO DIA', 'CASA DE', 'CASA DEL', 'PALACIO', 'COLISEO', 'POLIDEPORTIVO',
  'CASETA COMUNAL', 'ESTACION DE POLICIA', 'ESTACION DE BOMBEROS', 'CUBIERTA',
  'CUBIERTAS', 'FACHADA', 'FACHADAS', 'BATERIA SANITARIA',
  'BATERIAS SANITARIAS', 'UNIDAD SANITARIA', 'UNIDADES SANITARIAS', 'BANOS',
  'LOCATIVA', 'LOCATIVAS', 'LOCATIVO', 'LOCATIVOS',
] as const

/**
 * Lo ÚNICO que puede ir entre el verbo y la edificación: conectores y palabras
 * que siguen hablando de la obra. Cualquier otra cosa en el medio dice que el
 * trabajo es sobre eso («mantenimiento de las sillas de la sede», «de los
 * equipos del hospital») o que la edificación es parte del nombre de un lugar.
 *
 * Es una lista cerrada a propósito: enumerar lo ajeno no termina nunca.
 */
const PALABRAS_DE_LA_OBRA: ReadonlySet<string> = new Set([
  ...VERBOS_DE_OBRA,
  'A', 'AL', 'DE', 'DEL', 'EL', 'LA', 'LAS', 'LOS', 'EN', 'Y', 'E', 'O', 'UN',
  'UNA', 'CON', 'PARA', 'TODO', 'COSTO', 'PREVENTIVO', 'CORRECTIVO',
  'INTEGRAL', 'GENERAL', 'MENOR', 'LOCATIVO', 'LOCATIVOS', 'LOCATIVA',
  'LOCATIVAS', 'ESPECIALIZADO', 'OBRA', 'OBRAS', 'CIVIL', 'CIVILES',
  'COMPLEMENTARIAS', 'INFRAESTRUCTURA', 'FISICA', 'AMPLIACION',
  'REFORZAMIENTO', 'ESTRUCTURAL', 'REHABILITACION', 'REMODELACION',
  'TERMINACION', 'ADECUACIONES', 'MEJORAS', 'NUEVA', 'NUEVO', 'NUEVAS',
  'ALGUNAS', 'ALGUNOS', 'DIFERENTES', 'DISTINTAS', 'ESPACIOS', 'AREA', 'AREAS',
  'ZONA', 'ZONAS', 'APOYO', 'OPERATIVO',
])

/** Aunque todo lo demás concuerde, con estas palabras no es obra. */
const NO_ES_OBRA: readonly string[] = [
  'SEDE ELECTRONICA', 'PODA', 'ARBOLES',
] as const

/** Cuántas palabras después del verbo se busca la edificación. */
const PALABRAS_HASTA_LA_EDIFICACION = 14

const TORRES_Y_ESTACIONES: readonly string[] = [
  'TORRE DE COMUNICACION', 'TORRE DE COMUNICACIONES',
  'TORRES DE COMUNICACION', 'TORRES DE COMUNICACIONES',
  'TORRE DE TELECOMUNICACION', 'TORRE DE TELECOMUNICACIONES',
  'TORRES DE TELECOMUNICACION', 'TORRES DE TELECOMUNICACIONES',
  'TORRE DE RADIOCOMUNICACIONES', 'TORRES DE RADIOCOMUNICACIONES',
  'ESTACION DE COMUNICACIONES', 'ESTACIONES DE COMUNICACIONES',
  'ESTACION DE TELECOMUNICACIONES', 'ESTACIONES DE TELECOMUNICACIONES',
  'ESTACION DE RADIOCOMUNICACIONES', 'ESTACIONES DE RADIOCOMUNICACIONES',
  'ESTACION REPETIDORA', 'ESTACIONES REPETIDORAS',
  'ESTACION BASE', 'ESTACIONES BASE',
] as const

/**
 * ¿El objeto EMPIEZA por construir, adecuar, mejorar, mantener o reparar una
 * edificación, o trata de una torre o estación de telecomunicaciones? Una
 * compra de muebles, equipos o materiales no cuenta.
 */
export function esObraSobreEdificacionOTorre(objeto: string | null | undefined): boolean {
  let norm = normalizarObjeto(objeto)
  if (norm === '' || esSoloUnaCompra(norm)) return false
  if (primerIndice(norm, APOYO_DE_PERSONAS) >= 0) return false
  if (primerIndice(norm, NO_ES_OBRA) >= 0) return false
  // «Suministro de radios …» es comprar equipos aunque hable de estaciones;
  // «adquisición, montaje y mantenimiento a torres» sí es trabajo sobre ellas.
  if (primerIndice(norm, TORRES_Y_ESTACIONES) >= 0) {
    return !VERBOS_DE_COMPRA.some(v => norm.startsWith(`${v} DE `))
  }

  let conEspacios = ` ${norm} `
  for (const f of FORMULAS_DE_PAGO) conEspacios = conEspacios.split(` ${f} `).join(' ')
  norm = conEspacios.trim()

  const idxVerbo = primerIndice(norm, VERBOS_DE_OBRA)
  if (idxVerbo < 0 || numeroDePalabra(norm, idxVerbo) > PALABRAS_DE_APERTURA) return false
  // «Suministro de … para el mantenimiento de la sede» empieza comprando.
  const idxCompra = primerIndice(norm, VERBOS_DE_COMPRA)
  if (idxCompra >= 0 && idxCompra < idxVerbo) return false

  const idxEdificacion = primerIndiceDespues(norm, NOMBRES_DE_EDIFICACION, idxVerbo)
  if (idxEdificacion < 0) return false
  // Las palabras que van entre el verbo y la edificación, sin contarlos.
  const enMedio = norm.split(' ').slice(
    numeroDePalabra(norm, idxVerbo), numeroDePalabra(norm, idxEdificacion) - 1)
  return enMedio.length <= PALABRAS_HASTA_LA_EDIFICACION
    && enMedio.every(p => PALABRAS_DE_LA_OBRA.has(p))
}

const ESPACIO_PUBLICO: readonly string[] = [
  'ANDEN', 'ANDENES', 'PLAZOLETA', 'PLAZOLETAS', 'PARQUE', 'PARQUES',
  'ESPACIO PUBLICO', 'ESPACIOS PUBLICOS',
] as const

const VIAS_Y_PAVIMENTO: readonly string[] = [
  'VIA', 'VIAS', 'VIAL', 'VIALES', 'CARRETERA', 'CARRETERAS',
  'PAVIMENTO', 'PAVIMENTOS', 'PAVIMENTACION',
] as const

/**
 * ¿El objeto habla de andenes, plazoletas, parques o espacio público? Si nombra
 * antes una vía o el pavimento, es una obra vial que los menciona: no cuenta.
 */
export function hablaDeEspacioPublico(objeto: string | null | undefined): boolean {
  const norm = normalizarObjeto(objeto)
  if (esSoloUnaCompra(norm)) return false
  const espacio = primerIndice(norm, ESPACIO_PUBLICO)
  if (espacio < 0) return false
  const via = primerIndice(norm, VIAS_Y_PAVIMENTO)
  return via < 0 || espacio < via
}

/**
 * Las rotativas cortas también son pedazos de otras palabras y apellidos:
 * «torre» trae personas de apellido Torres o Torrente. Se exige la palabra.
 * «TORRES» solo cuenta cuando lo que la rodea la hace sustantivo.
 */
const ROTATIVAS_CORTAS: Readonly<Record<string, RegExp>> = {
  torre: / (TORRE|(LAS|DE|A|EN) TORRES|TORRES (DE|METALICAS|AUTOSOPORTADAS)) /,
  andenes: / (ANDEN|ANDENES) /,
  cubierta: / (CUBIERTA|CUBIERTAS) /,
}

/**
 * `false` cuando la fila llegó por una rotativa corta y el objeto no la trae
 * como palabra. Para cualquier otra palabra de búsqueda, `true`.
 */
export function traeLaPalabraCompleta(
  objeto: string | null | undefined, palabraDeBusqueda: string,
): boolean {
  const forma = ROTATIVAS_CORTAS[palabraDeBusqueda.trim().toLowerCase()]
  return forma === undefined || forma.test(` ${normalizarObjeto(objeto)} `)
}

/** Todas las claves de familia, para inicializar conteos sin olvidar ninguna. */
export const CLAVES_FAMILIAS_AJENAS: readonly string[] =
  FAMILIAS_AJENAS.map(f => f.clave)
