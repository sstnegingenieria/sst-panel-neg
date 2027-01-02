/**
 * Módulo Licitaciones (sub-bloque 1.1) — modelo, máquina de estados y patch
 * builders puros. CERO Firestore, CERO React, CERO UI: este archivo describe
 * la forma del documento y las transiciones legales, nada más.
 *
 * Patrón calcado de `types/sigp/tarea.ts`: los helpers de patch son PUROS —
 * validan la transición y devuelven el objeto a persistir, o `null` si el
 * movimiento no es legal. La UI (bloque posterior) persiste EXACTAMENTE lo
 * que devuelven; no improvisa writes.
 *
 * LAS CINCO INVARIANTES (cada una con su validador puro y su test):
 *  1. `estado === 'descartada'` <=> `motivo_descarte !== null`.
 *  2. `activa === false` <=> estado inactivo (terminales + descartada).
 *     DERIVADA — la mantienen los builders, nunca se escribe a mano.
 *  3. PORTERO: con `semaforo === 'rojo'` no se avanza a en_preparacion /
 *     manifestada / presentada salvo que exista `override_manual`.
 *  4. `override_manual !== null` implica `por` y `motivo` no vacíos y
 *     `semaforo_anterior` igual al valor real previo al override.
 *  5. `semaforo_version` NO se muta como efecto colateral de un recálculo:
 *     cambiar de criterio es un acto explícito que declara la versión que
 *     se está dejando atrás.
 *  6. Los estados de COMPROMISO y de RESULTADO exigen `consecutivo`; los tres
 *     estados de triage (detectada, en_evaluacion, descartada) lo admiten
 *     vacío. Implicación en un solo sentido — ver ESTADOS_EXIGEN_CONSECUTIVO.
 *     NO aplica a los registros `migrado` (ver el campo).
 *  7. `consecutivo` es inmutable una vez asignado. La única transición legal
 *     es `'' -> 'LIC-AAAA-NNNN'`, y ocurre UNA vez.
 *  8. GATE DE CUMPLIMIENTO (A.1): no se pasa a `presentada` si el checklist
 *     del pliego tiene requisitos SIN VERIFICAR, ni con requisitos que NO
 *     CUMPLEN salvo override con motivo escrito. El predicado es
 *     `puedePresentar` de `utils/sigp/cumplimiento.ts` — el MISMO que usa la
 *     UI para deshabilitar el botón, con test de que no divergen.
 */
import type { ConfirmacionSecop } from '../../utils/sigp/publicacionSecop'
import type { Timestamp } from 'firebase/firestore'
import type { Rol } from './roles'
import { ROLES_CIERRA_REVISION_GERENCIA, ROLES_ASIGNA_LICITACION, esAsignableALicitacion } from './permisos'
// Función PURA de la capa de utils. Precedente de la casa: `proyecto.ts` y
// `preventivos.ts` importan `esCoordenadaValida` de `utils/geo`.
import { puedePresentar } from '../../utils/sigp/cumplimiento'
import type { OverrideCumplimiento } from '../../utils/sigp/cumplimiento'
import type { Requisito } from './requisito'

export type { Timestamp }

// ── Vocabularios cerrados ────────────────────────────────────────────────────

export const MODALIDADES_LICITACION = [
  'minima_cuantia', 'menor_cuantia', 'licitacion_publica',
  'seleccion_abreviada', 'regimen_especial', 'otra',
] as const
export type ModalidadLicitacion = typeof MODALIDADES_LICITACION[number]

export const ORIGENES_LICITACION = ['secop_ii', 'secop_i', 'manual'] as const
export type OrigenLicitacion = typeof ORIGENES_LICITACION[number]

export const SEMAFOROS = ['verde', 'amarillo', 'rojo'] as const
export type Semaforo = typeof SEMAFOROS[number]

/**
 * Los nueve estados que SECOP II publica en `estado_del_procedimiento`,
 * normalizados. Medidos sobre la colección completa el 4-dic-2026, sin un
 * solo nulo. El vocabulario crudo y los volúmenes están en
 * `ESTADO_FUENTE_SECOP` (`utils/sigp/secopMapeo.ts`).
 *
 * ESTE NO ES EL ESTADO DE NEG. `EstadoLicitacion` es la decisión de NEG sobre
 * el proceso; esto es lo que la ENTIDAD dice del proceso. Los dos conviven: un
 * proceso puede estar `presentada` para NEG y `cancelado` en la fuente, y las
 * dos cosas son ciertas.
 */
export const ESTADOS_FUENTE_SECOP = [
  'seleccionado', 'publicado', 'evaluacion', 'cancelado', 'borrador',
  'abierto', 'aprobado', 'en_aprobacion', 'suspendido',
] as const
export type EstadoFuenteSecop = typeof ESTADOS_FUENTE_SECOP[number]

/**
 * Los estados de la fuente que dicen «este proceso ya no está en juego».
 *
 * `suspendido` entra con `cancelado` a propósito: suspendido no es cancelado
 * —puede reanudarse— pero tampoco es un proceso al que se le pueda armar una
 * propuesta con el reloj corriendo. Son 168 filas en todo el dataset, así que
 * el caso es raro; tratarlo como «mirá esto» cuesta nada y no tratarlo cuesta
 * una propuesta armada contra un cronograma congelado.
 */
export const ESTADOS_FUENTE_DETENIDOS: readonly EstadoFuenteSecop[] = [
  'cancelado', 'suspendido',
]

export const ESTADOS_LICITACION = [
  'detectada', 'en_evaluacion', 'descartada', 'en_preparacion',
  'manifestada', 'presentada', 'adjudicada', 'perdida',
  'rechazada', 'revocada', 'desierta',
] as const
export type EstadoLicitacion = typeof ESTADOS_LICITACION[number]

/**
 * Por qué se descartó. VOCABULARIO CERRADO: el texto libre no se cuenta, y lo
 * que no se cuenta no responde "¿el radar sirve?" ni "¿por qué dejamos pasar
 * 117 procesos el año pasado?".
 *
 * LOS OCHO PRIMEROS SON MEDIDOS, no diseñados: salen del registro real de
 * Karen, normalizados en `mapearMotivoDescarte` con sus erratas incluidas
 * (`MYPIME`, `PRESUPUESTTO`). Los cinco de arriba explican el 94 % de 121
 * descartes (sorteo 26 % · MiPyme 24 % · experiencia 20 % · presupuesto 17 % ·
 * indicadores 7 %).
 *
 * LOS CUATRO ÚLTIMOS son del mundo del RADAR (B.3) y no existían porque el
 * radar no existía. Nunca vienen del registro histórico, así que
 * `mapearMotivoDescarte` no los conoce ni tiene por qué.
 */
export const MOTIVOS_DESCARTE = [
  'SORTEO', 'LIMITACION_MIPYME', 'EXPERIENCIA', 'INDICADORES',
  'BAJO_PRESUPUESTO', 'UBICACION', 'CAPACIDAD',
  // ── Del radar (B.3) ──
  'RUIDO_LEXICO', 'FUERA_DE_ALCANCE', 'PLAZO_IMPOSIBLE', 'DUPLICADO',
  // ── Del radar (v1.2, 4-dic-2026) ──
  // La ENTIDAD paró el proceso: no es un «no» de NEG ni un defecto del
  // léxico. Existe como motivo propio porque, sin él, una cancelación se
  // descartaba con `OTRO`, y al final del año «otro» no se puede leer: la
  // razón más frecuente quedaría escondida en el balde de lo inclasificable.
  // Medido el 4-dic-2026 sobre el filtro del radar: 4.022 de 40.403
  // portafolios en `Cancelado`, uno de cada diez.
  //
  // NO lo escribe el radar. El panel lo PROPONE cuando la fuente dice
  // cancelado y nadie ha decidido todavía; confirmarlo es de una persona.
  // Sobre un estado que ya movió una persona no se propone nada: ahí solo se
  // anota (ver `lecturaDeLaFuente`).
  'CANCELADO_EN_LA_FUENTE',
  'OTRO',
] as const
export type MotivoDescarte = typeof MOTIVOS_DESCARTE[number]

/**
 * LOS DOS QUE SE CONFUNDEN, y por qué son dos y no uno.
 *
 * `RUIDO_LEXICO` es un defecto DEL INSTRUMENTO: el léxico trajo algo que no
 * debía. `FUERA_DE_ALCANCE` es una detección CORRECTA con un "no" de negocio.
 *
 * El caso que los separa: un proceso de transmisión a 230 kV cuyo objeto dice
 * "redes eléctricas". El léxico ACERTÓ —ese término es vocabulario de NEG— y
 * NEG igual no lo hace. Si eso se marca como ruido, la métrica dice que el
 * léxico es peor de lo que es, y el "arreglo" sería borrar términos que
 * funcionan: el inverso de para qué existe el motivo.
 *
 * La prueba para quien descarta cabe en una línea, y el formulario la HACE en
 * vez de confiar en que alguien se acuerde (`ModalDescartar`):
 *     ¿el léxico se equivocó, o acertó y aun así no lo queremos?
 *
 * ⚠ CONDICIÓN DE REVISIÓN (acordada con Giovanny el 11-nov-2026): si a los
 * TRES MESES los dos motivos se usan de forma intercambiable, SE FUSIONAN. Eso
 * se mide con número —la distribución de ambos sobre los descartes del radar—,
 * no con impresiones.
 */
export const MOTIVOS_DESCARTE_DEL_LEXICO: MotivoDescarte[] = ['RUIDO_LEXICO', 'FUERA_DE_ALCANCE']

export const MOTIVOS_SEMAFORO = [
  'MODALIDAD_SIN_HISTORIAL', 'MENOR_CUANTIA', 'SORTEO', 'LIMITACION_MIPYME', 'REQUIERE_LECTURA',
  // ── v1.2 (4-dic-2026) ──
  // Hubo fase de manifestación de interés y NADIE anotó su fecha límite. No
  // es un reproche: esa fecha no está en datos abiertos (medido: en el 85,8 %
  // de 10.421 procesos de 2026 la columna de recepción vale lo mismo en la
  // fila de manifestación y en la de oferta — o sea es el límite de la
  // OFERTA, estampado también sobre la otra). La única forma de tenerla es
  // que alguien la lea del portal.
  //
  // Es amarillo y no rojo porque lo que falta es el dato, no el proceso: lo
  // que hay que hacer es mirar el portal, no descartar.
  'MANIFESTACION_SIN_CONFIRMAR',
] as const
export type MotivoSemaforo = typeof MOTIVOS_SEMAFORO[number]

// ── Sub-tipos ────────────────────────────────────────────────────────────────

/** Entidad contratante. `orden` y geografía llegan de SECOP tal cual. */
export interface EntidadLicitacion {
  nombre: string
  nit: string
  orden: string
  departamento: string
  ciudad: string
}

/** Hitos del proceso. `null` es información, no ausencia de dato: un
 *  `sorteo: null` significa "este proceso no tiene sorteo de consolidación",
 *  y el motor del semáforo lo lee así. */
export interface CronogramaLicitacion {
  publicacion: Timestamp | null
  manifestacion: Timestamp | null
  sorteo: Timestamp | null
  cierre: Timestamp | null
  adjudicacion: Timestamp | null
}

/**
 * EL REGISTRO DE LA FECHA LÍMITE DE MANIFESTACIÓN (v1.2).
 *
 * `cronograma.manifestacion` guarda la FECHA; esto guarda su PROCEDENCIA.
 * Son dos cosas y hacen falta las dos: una fecha sin autor no se puede
 * contrastar con nada, y «¿de dónde salió esto?» es exactamente la pregunta
 * que alguien va a hacer cuando una fecha no cuadre con el portal.
 *
 * `fuente` es un literal CERRADO a propósito. Dejarlo como `string`
 * invitaría a escribir «correo» o «me dijeron», que es justo lo que no debe
 * sostener un dato que decide si un proceso se puede presentar. Cada vez que
 * aparece una procedencia legítima se agrega al literal, y el compilador
 * obliga a revisar cada lugar que lo lee.
 *
 * ── `'dato_abierto'` (27-dic-2026) ──────────────────────────────────────
 * Hasta hoy el único valor era `'portal'`, con el argumento de que «el dato no
 * existe en datos abiertos». **Resultó que sí existe**: el dataset
 * `f3ev-294c` trae `plazo_para_manifestaci_n` lleno en los 1.661 procesos de
 * menor cuantía publicados del 1 al 22 de diciembre de 2026 (ver
 * `cronogramaAbierto.ts`). El radar lo lee solo y ya no hay que copiarlo del
 * portal proceso por proceso.
 *
 * Las dos procedencias NO valen lo mismo y por eso se distinguen:
 *  · `'portal'` — lo leyó una persona en SECOP. **Gana siempre.** El radar no
 *    lo pisa ni cuando el dato abierto dice otra cosa; cuando difieren, la
 *    bandeja muestra las dos y la persona decide.
 *  · `'dato_abierto'` — lo trajo la corrida. Es bueno para trabajar y se
 *    refresca en cada corrida, pero no sustituye una lectura del portal: por
 *    eso la fila lleva la leyenda que pide confirmarlo antes de decidir.
 *
 * SIGUE SIENDO CAMPO PROTEGIDO cuando la fuente es `'portal'`: lo escribe una
 * persona y el radar no lo toca nunca (`CAMPOS_PROTEGIDOS` de
 * `radarCorrida.ts`).
 */
export interface RegistroManifestacion {
  /** uid de quien lo registró, o `ACTOR_RADAR` si lo trajo la corrida. */
  por: string
  /** Cuándo se registró. NO es la fecha límite: esa va en el cronograma. */
  en: Timestamp
  /** `ficha_buscador`: la leyó el buscador de la ficha; nadie la ha confirmado. */
  fuente: 'portal' | 'dato_abierto' | 'ficha_buscador'
}

/**
 * LO QUE EL DATO ABIERTO DICE DEL CRONOGRAMA, aparte (27-dic-2026).
 *
 * Esto NO vive dentro de `cronograma` y la separación es deliberada:
 *
 *  1. `cronograma.manifestacion` es la fecha que GOBIERNA — la que ordena la
 *     bandeja y dispara los avisos. Si el radar escribiera ahí encima, una
 *     fecha leída del portal por una persona desaparecería en la siguiente
 *     corrida, que es exactamente lo que no puede pasar.
 *  2. Teniendo las dos por separado, «si no coinciden se muestran las dos»
 *     sale solo: no hay que guardar un histórico ni adivinar cuál era cuál.
 *  3. Es campo del radar, refrescable, y no toca ningún campo protegido.
 *
 * `leido_en` es cuándo lo trajo la corrida, y es lo que sostiene la leyenda
 * «Según dato abierto del [fecha]» de la bandeja. Sin esa fecha la leyenda
 * sería un adorno: lo que la hace útil es saber si el dato es de esta mañana
 * o de hace tres semanas.
 */
export interface CronogramaAbiertoLicitacion {
  /** Plazo de manifestación de interés según `f3ev-294c`. */
  manifestacion: Timestamp | null
  /** Realización del sorteo según `f3ev-294c`. */
  sorteo: Timestamp | null
  /** Cuándo lo leyó la corrida. */
  leido_en: Timestamp
  /**
   * Las filas del proceso se contradicen entre sí: no se guardó fecha. La
   * bandeja sigue pidiendo verificar en SECOP.
   */
  en_conflicto: boolean
}

/**
 * EL REGISTRO DE LA ASIGNACIÓN (Cambio A, 26-dic-2026).
 *
 * `responsable_uid` dice QUIÉN responde; esto dice QUIÉN LO DECIDIÓ y cuándo.
 * Hacen falta los dos, y el segundo por una razón que no es de trazabilidad
 * sino de corrección: `responsable_uid` existe desde antes y **no siempre
 * significa lo mismo**.
 *
 * ── LAS TRES POBLACIONES DEL CAMPO ──────────────────────────────────
 *  · Radar: nace `''` a propósito — nadie responde por un proceso que nadie
 *    miró todavía (`radarCorrida.ts`).
 *  · Alta manual: queda el uid del creador (`LicitacionNueva.tsx`).
 *  · HISTÓRICOS IMPORTADOS: quedó el uid de quien CORRIÓ LA IMPORTACIÓN
 *    (`functions/scripts/importar-licitaciones.js`). No es un responsable: es
 *    un rastro del acto de migrar.
 *
 * Por eso la UI no pregunta «¿tiene `responsable_uid`?» sino
 * `tieneAsignacionFormal()` — es decir, ¿hay un registro de que ALGUIEN
 * DECIDIÓ esto? Sin esa distinción, los históricos dirían que son de alguien
 * que nunca los trabajó, y eso es peor que no decir nada: una asignación falsa
 * se lee como un reparto hecho.
 *
 * Y por eso mismo entregar esto NO necesita tocar producción. El campo viejo
 * se queda como está y el significado nuevo lo aporta el registro.
 *
 * Calca a `RegistroManifestacion` a propósito: el documento de licitación no
 * tiene array `historial`, su trazabilidad vive en sub-objetos `*_registro`.
 * Esto entra en ese idioma y no inventa uno nuevo.
 */
export interface RegistroAsignacion {
  /** uid de quien ASIGNÓ (no del asignado — ése es `responsable_uid`). */
  por: string
  /** Nombre de quien asignó, foto para pintar sin releer `users`. */
  por_nombre: string
  /** Cuándo se decidió. */
  en: Timestamp
}

/**
 * LA COLA DE REVISIÓN DE GERENCIA (v1.2).
 *
 * Un proceso cuya manifestación estaba ABIERTA cuando el radar lo encontró y
 * cuyo plazo pasó sin que nadie registrara la fecha límite ni lo descartara
 * con motivo. No sale de la vista: queda en una cola que cierra gerencia.
 *
 * ── EL TEXTO ES NEUTRO, Y NO ES COSMÉTICA ───────────────────────────────
 * Se llama «revisión de gerencia», nunca «incumplimiento». La diferencia es
 * de verdad, no de tono: el módulo no está en servicio todavía, los avisos
 * del punto 6 acaban de construirse, y la fecha que falta no está en datos
 * abiertos. Llamar «incumplimiento» a una omisión que el sistema no podía
 * evitar sería escribir una afirmación falsa en la pantalla de alguien.
 *
 * ── POR QUÉ EXIGE JUSTIFICACIÓN Y NO SE CIERRA SOLA ─────────────────────
 * Porque el valor de la cola es lo que queda escrito, no el cero. Una cola
 * que se vacía con un clic produce el mismo silencio que había antes.
 */
export interface RevisionGerencia {
  /** Qué pasó, en palabras de quien justifica. Obligatoria y no vacía. */
  justificacion: string
  /** uid de quien justificó. */
  por: string
  en: Timestamp
  /** uid de gerencia que la dio por revisada. `null` = sigue abierta. */
  revisada_por: string | null
  revisada_en: Timestamp | null
}

/** Anulación manual del semáforo (invariante 4). Registra QUIÉN, CUÁNDO,
 *  POR QUÉ y QUÉ valor había antes — sin las cuatro cosas no es auditable. */
export interface OverrideSemaforo {
  por: string
  en: Timestamp
  motivo: string
  semaforo_anterior: Semaforo
}

/** Ganador del proceso (solo con resultado conocido). */
export interface GanadorLicitacion {
  nombre: string
  nit: string
}

// ── Procedencia: cómo llegó el proceso a la colección ───────────────────────

/**
 * Qué señal produjo el veredicto del radar. Un veredicto sin señal no es
 * auditable.
 *
 * VIVE AQUÍ Y NO EN `utils/sigp/secopMapeo.ts`, donde nació: el DOCUMENTO
 * persiste este valor, así que su dueño es el tipo del documento. Tenerlo en
 * utils obligaba a que `types/` importara de `utils/` para declarar el campo
 * —la dependencia al revés, y circular, porque el mapeo ya importa de aquí—.
 */
export type SenalClasificacion =
  | 'codigo_en_familia'
  /** Clase con adjudicación probada Y el objeto habla del trabajo de NEG. */
  | 'codigo_en_clase_con_texto'
  /**
   * Clase con adjudicación probada pero el léxico NO reconoce el objeto: los
   * 24 de ferretería pura de 2025. Entran por EVIDENCIA (NEG ganó bajo ese
   * código), no porque el texto lo diga, así que llevan señal aparte y el
   * reporte de cada corrida los separa — para que en tres meses se pueda ver
   * si alguno se trabajó o si entraron para nada.
   */
  | 'codigo_en_clase_sin_texto'
  /**
   * El código cae en una clase que NEG decidió dejar FUERA DE SU ALCANCE
   * (calderas, instrumentación). Señal propia y no `codigo_fuera_de_familia`
   * porque son cosas distintas: aquélla es «el código no es nuestro», ésta es
   * «el código ES de una familia nuestra y aun así no lo queremos». Mezclarlas
   * haría imposible medir el costo de la decisión, y además imprimiría un motivo
   * falso sobre un proceso que sí estaba en familia.
   */
  | 'codigo_en_clase_excluida'
  /**
   * El objeto coincidía con el léxico, pero nombra algo que NEG no hace
   * —software, dotación— y un término de BLOQUEO lo vetó. Lleva señal aparte
   * de `sin_codigo_ni_texto` porque no es lo mismo: ahí el texto no dijo
   * nada, acá dijo algo y se le respondió. Los términos hallados se
   * conservan, que es la única forma de ver después dónde se equivocó el
   * léxico.
   */
  | 'texto_vetado'
  /**
   * El código PRINCIPAL no es de NEG —o todavía no existe—, pero la entidad
   * declaró trabajo nuestro en una categoría SECUNDARIA **y** el objeto habla
   * nuestro idioma. Se exigen las dos cosas: con el secundario solo, el cajón
   * medía 2.052 procesos/año y tres cuartas partes no traían una palabra del
   * léxico.
   *
   * Señal aparte, y no `texto_coincide`, porque la evidencia es de otra clase:
   * acá habló un código declarado por la entidad, no unas palabras del objeto.
   * Y aparte de los `si`, porque un secundario dice que el proceso INCLUYE
   * esto, no que SEA esto: es el cajón de menor confianza, y con señal propia
   * la bandeja puede separarlo en vez de mezclarlo.
   */
  | 'codigo_en_secundarios'
  /**
   * El código es ajeno, pero el objeto es obra sobre una edificación, sobre una
   * torre o estación de telecomunicaciones o sobre espacio público. Entra al
   * Radar en el grupo «Por verificar»: alguien lo lee y decide.
   */
  | 'obra_con_codigo_ajeno'
  | 'codigo_fuera_de_familia'
  | 'texto_coincide'
  | 'sin_codigo_ni_texto'
  | 'fuera_de_territorio'
  /**
   * El OBJETO habla de una familia que NEG no persigue —ascensores,
   * extintores, aire acondicionado, vehículos, cómputo, aseo, vigilancia,
   * seguros, alimentos, combustible, vías, acueducto, alcantarillado, plantas
   * de tratamiento— y es el sujeto del contrato, no algo que se nombra de
   * paso.
   *
   * Señal propia, y no `texto_vetado`, porque son dos cosas distintas: un
   * negativo del léxico veta una PALABRA («software») dondequiera que esté;
   * esto evalúa DE QUÉ TRATA el objeto y deja entrar «adecuación del
   * edificio, incluye ascensor». Mezclarlas volvería imposible medir el costo
   * de esta decisión, que es justo lo que el área comercial va a querer
   * revisar.
   */
  | 'objeto_fuera_de_alcance'
  /**
   * El objeto no permite decidir: viene vacío, es solo un número, se reduce a
   * «LICITACIÓN PÚBLICA», o nombra a la vez una familia ajena y una
   * edificación sin que el orden diga cuál es el trabajo.
   *
   * NO es una exclusión: es la admisión de que no se sabe. No nace en el
   * Radar —entrar a ciegas sería peor— pero queda contado y con su motivo,
   * para que una persona pueda mirarlo y admitirlo a mano.
   */
  | 'objeto_por_verificar'

/**
 * De dónde salió la fecha con la que se ubica el proceso en el tiempo
 * (trampa 12 del mapeo). Vive en el tipo del DOCUMENTO porque desde el PR #252
 * el documento lo persiste; `utils/sigp/secopMapeo.ts` lo re-exporta para no
 * romper a quien ya lo importaba de ahí.
 */
export type OrigenFecha = 'publicacion' | 'recepcion_de_ofertas' | 'ninguna'

/**
 * Por qué el radar trajo este proceso. `null` en todo lo que no vino del radar
 * —tecleado a mano o importado del registro histórico—, y ESO ES LA DECISIÓN
 * que reparte la bandeja (D1): la procedencia decide, no el estado. Una
 * `detectada` escrita a mano es trabajo que alguien eligió; lo que el radar
 * trajo solo todavía no es de nadie.
 *
 * El bloque ya se escribía en Firestore desde la primera corrida del radar y
 * el panel no lo declaraba: el dato estaba ahí y era invisible para la UI.
 */
export interface ProcedenciaRadar {
  senal: SenalClasificacion
  /** Términos del léxico que lo trajeron. Vacío si entró por código. */
  terminos: string[]
  /** Con qué versión del léxico se clasificó. */
  vocabulario_version: string
  /** Id de la corrida que lo creó. Lo sella el escritor, no el mapeo. */
  corrida: string | null
  /**
   * LA FASE DEL PROCESO EN SECOP, literal: «Presentación de oferta»,
   * «Manifestación de interés (Menor Cuantía)», «Presentación de
   * observaciones»… `null` cuando el origen no la trae.
   *
   * ── POR QUÉ IMPORTA, MEDIDO ────────────────────────────────────────────
   * En una MENOR CUANTÍA, quien no manifestó interés antes del límite NO
   * puede presentar oferta, aunque la fecha de cierre siga vigente. El límite
   * de manifestación NO se publica en datos abiertos (`fecha_de_recepcion_de`
   * vale lo mismo en las dos filas en el 85,8 % de 10.421 procesos de 2026:
   * es el límite de la OFERTA, estampado también sobre la fila de
   * manifestación). La fase es lo que SÍ lo dice: un proceso en
   * «Presentación de oferta» ya pasó la manifestación.
   *
   * Medido además: la manifestación se abre, 5 días después (mediana) se abre
   * la fase de oferta, y 4 días después vence. En un proceso de ~9 días la
   * puerta se cierra sobre el día 5 — y al día 6 el `cierre` todavía muestra
   * 3 o 4 días por delante.
   */
  fase: string | null
  /**
   * Las fases por las que el proceso YA pasó, en orden, tal como el origen las
   * dejó escritas en la referencia.
   *
   * Es la evidencia de que hubo manifestación de interés — y hay que guardarla
   * porque el número de proceso se limpia. `menor_cuantia` no alcanza para
   * saberlo: la modalidad «Sin Manifestacion Interes» (4.817 procesos) también
   * mapea ahí.
   */
  fases_previas: string[]
  /**
   * `id_del_portafolio` — LO ÚNICO QUE UNE LAS FASES DE UN MISMO PROCESO.
   *
   * Las filas de un mismo proceso NO comparten `id_del_proceso` (cruzan 0 de
   * 11.463 medidas); comparten el portafolio (cruzan 10.421, el 90,9 %). Y
   * como el id del documento sale de `id_del_proceso`, **cada fase entra como
   * documento propio**: el radar ya trae todas las filas, solo que sin saber
   * que son la misma licitación.
   *
   * Cuánto se nota depende de la ventana —1,16 filas por portafolio a 12 días;
   * 1,50 en el año—, porque las fases están a ~9 días una de otra. Con el
   * solape en 4 el problema está escondido; al ampliarlo aparece. Por eso este
   * campo entra ANTES de la restitución del solape.
   */
  portafolio: string | null
  /**
   * DE DÓNDE SALIÓ LA FECHA DEL PROCESO, en el DOCUMENTO y no solo en la meta.
   *
   * Hasta la corrida de noviembre `origen_fecha` vivía únicamente en
   * `MetaIngesta` —"para el reporte y el triage, no para el doc"—, y eso
   * bastaba mientras las dos poblaciones entraban juntas. Desde que la corrida
   * automática excluye las filas sin ninguna fecha (`incluir_sin_fecha: false`,
   * PR #252), un `'ninguna'` SOLO puede venir del BARRIDO AUTORIZADO del
   * backlog: el campo es la marca que distingue esas filas de las del flujo
   * normal, y es lo que la bandeja muestra en el chip de procedencia.
   */
  origen_fecha: OrigenFecha
}

/**
 * ¿EL LÉXICO PARTICIPÓ en que este proceso entrara?
 *
 * No es lo mismo que `esDelRadar`, y la diferencia importa en un solo lugar
 * pero importa mucho: la pregunta del descarte («¿el léxico se equivocó, o
 * acertó y aun así no lo queremos?») solo tiene sentido si hubo léxico.
 *
 * Un proceso que entró por CÓDIGO sin que el texto dijera nada —señal
 * `codigo_en_clase_sin_texto`, los de ferretería pura— vino por EVIDENCIA de
 * adjudicación, no porque el vocabulario reconociera el objeto. Marcarlo
 * `RUIDO_LEXICO` diría que el léxico falló en algo donde el léxico no opinó, y
 * arruinaría exactamente la métrica que `RUIDO_LEXICO` existe para dar — el
 * mismo daño que D4 vino a evitar, una capa más abajo.
 *
 * El predicado es `terminos.length > 0` y no una lista de señales: los
 * términos SON la huella de que el vocabulario coincidió. Una señal nueva no
 * obliga a acordarse de actualizar esto.
 */
export function lexicoParticipo(radar: ProcedenciaRadar | null | undefined): boolean {
  return radar != null && radar.terminos.length > 0
}

/**
 * ¿Lo trajo el radar?
 *
 * COMPARA CONTRA `null` CON `!=` A PROPÓSITO (no `!== null`): los documentos
 * que ya están en producción —los ~350 del registro histórico y los tecleados
 * antes de este bloque— NO TIENEN el campo, así que al leerlos llega
 * `undefined`. Con `!== null` un histórico daría `true` y la bandeja lo
 * mandaría a la sección del radar, que es exactamente al revés.
 *
 * Los caminos de creación sí escriben `null` explícito desde este bloque; esta
 * guarda es para lo que se escribió antes y no se va a reescribir.
 */
export function esDelRadar(
  l: { radar?: Partial<ProcedenciaRadar> | null },
): boolean {
  // Es una comprobacion de NULIDAD, no de forma: por eso admite un bloque
  // parcial. Un acto que lee un documento crudo de Firestore tiene
  // `portafolio` y `fases_previas` y nada mas, y eso ya alcanza para responder
  // la pregunta que esta funcion hace.
  return l.radar != null
}

/**
 * ¿Llegó sin que nadie lo tecleara? Lo del radar y lo del buscador público son
 * la misma cola: esperan que alguien los admita o los descarte. `esDelRadar`
 * sigue siendo solo el dato abierto, que es lo que mide su frescura.
 */
export function llegoSolo(
  l: { radar?: Partial<ProcedenciaRadar> | null, puerta?: object | null },
): boolean {
  return esDelRadar(l) || l.puerta != null
}

/**
 * Por qué la PUERTA trajo un proceso: el rastro de quién, cuándo y de qué
 * turno salió.
 *
 * Vive en el documento y no en una colección de turnos por una razón que no es
 * de gusto: las reglas de `licitaciones` admiten `create` con la sesión de la
 * persona, y una colección nueva necesitaría una regla nueva — o sea un
 * despliegue, que es un acto de Giovanny. Puesto acá, el rastro existe desde
 * el primer día y sin tocar reglas. Lo que NO alcanza a guardar así es lo
 * EXCLUIDO (un documento inactivo no se puede crear: la regla exige
 * `activa == true`), y eso queda dicho como pendiente.
 */
export interface ProcedenciaPuerta {
  /** El turno de lectura del que salió. Varios procesos comparten turno. */
  turno_id: string
  /** Cuántas filas leyó ESE turno. Da escala a lo que la persona confirmó. */
  leidos: number
  /** Quién confirmó el turno. Es la misma persona que firma `creado_por`. */
  confirmado_por: string
  /** La palabra del buscador que lo encontró. Sirve para afinar la lista. */
  palabra_origen: string
  /**
   * Entró pese a que el filtro no supo decidirlo. No es una queja: es la
   * diferencia entre «el filtro lo aprobó» y «una persona lo admitió igual»,
   * y sin ella no hay forma de revisar después si el filtro se quedó corto.
   */
  admitido_con_duda: boolean
  /** El motivo de la duda, cuando la hubo. */
  motivo_duda: string | null
  /** Entró solo, sin que nadie revisara el turno. */
  automatico?: boolean
  /** El filtro no supo decidirlo y nadie lo ha mirado: va a «Por verificar». */
  por_verificar?: boolean
  /** Gerencia deshizo el turno que lo trajo. */
  deshecho?: { por: string, en: Timestamp } | null
}

// ── Documento de la colección `licitaciones` ─────────────────────────────────

export interface Licitacion {
  /**
   * LIC-AAAA-NNNN (padding 4, serie anual). DIFERIDO: nace en `''` y se quema
   * al MATERIALIZAR — al entrar en `en_preparacion`, que es donde NEG se
   * compromete con horas de trabajo. Un proceso detectado en SECOP y
   * descartado a los dos minutos no gasta número (contigüidad ISO, misma
   * costumbre que SOL/VIS/COT/PEA).
   *
   * Si ya se quemó y luego el proceso se descarta, el número SE CONSERVA: el
   * hueco en la serie es legítimo y trazable, igual que en SOL.
   *
   * Invariantes 6 y 7 — ver `consecutivoConsistente` y
   * `transicionConsecutivoValida`.
   */
  consecutivo: string
  numero_proceso: string
  id_secop: string | null
  origen: OrigenLicitacion
  /** Por qué lo trajo el radar, o `null` si no vino de ahí. Ver `esDelRadar`. */
  radar: ProcedenciaRadar | null
  /**
   * Por qué lo trajo LA PUERTA — el botón sobre el buscador público — o
   * `null`/ausente si no vino de ahí.
   *
   * Bloque aparte de `radar` y no un `origen` más, por la misma razón que
   * `radar` no es un `origen`: dicen cosas distintas. `origen` es de qué
   * SISTEMA sale el proceso (SECOP II); esto es por qué CAMINO llegó a la
   * bandeja. Los dos caminos leen el mismo SECOP II.
   *
   * OPCIONAL: todo lo que ya está en producción nació sin él, y `undefined`
   * ahí significa «no vino por la puerta», que es la verdad.
   */
  puerta?: ProcedenciaPuerta | null
  /**
   * EL ESTADO QUE LA FUENTE REPORTA, refrescado en cada corrida del radar.
   *
   * OPCIONAL a propósito: los documentos que ya están en producción —los del
   * registro histórico y todo lo que el radar creó antes del 4-dic-2026— NO
   * tienen el campo, así que al leerlos llega `undefined`. Eso significa «no
   * se sabe», y no se puede confundir con `null`, que significa «el origen no
   * lo trajo o trajo algo fuera del vocabulario». Ninguno de los dos significa
   * «vigente»: quien lea este campo tiene que tratar el caso sin dato, y por
   * eso no se declara `EstadoFuenteSecop | null` a secas.
   *
   * NO ES `estado`. `estado` es la decisión de NEG y nadie la sobrescribe.
   */
  estado_fuente?: EstadoFuenteSecop | null
  /**
   * La fase de SECOP en la última lectura. Se refresca, a diferencia de
   * `radar.fase`, que es la del nacimiento. Ausente en lo que el radar no ha
   * vuelto a leer.
   */
  fase_actual?: string | null
  url_proceso: string
  entidad: EntidadLicitacion
  objeto: string
  categoria_unspsc: string | null
  modalidad: ModalidadLicitacion
  presupuesto_oficial: number
  lotes: number
  cronograma: CronogramaLicitacion

  // ── Semáforo: valor, por qué, con qué criterio y cuándo ──
  semaforo: Semaforo
  semaforo_motivos: MotivoSemaforo[]
  /** Versión del CRITERIO que produjo este semáforo (SEMAFORO_VERSION del
   *  motor). Invariante 5: no se mueve por efecto colateral. */
  semaforo_version: string
  semaforo_calculado_en: Timestamp
  override_manual: OverrideSemaforo | null

  // ── Manifestación de interés (v1.2; el dato abierto llegó el 27-dic) ──
  /**
   * Procedencia de `cronograma.manifestacion`. `null` = la fecha no se ha
   * registrado (o se registró antes de que este campo existiera, que para
   * efectos prácticos es lo mismo: no se sabe de dónde salió).
   *
   * Opcional porque los documentos que ya están en producción no lo tienen.
   */
  manifestacion_registro?: RegistroManifestacion | null
  /** Cada vez que gerencia corrigió esa fecha, con el valor que había antes. */
  correcciones_manifestacion?: CorreccionManifestacion[]
  /**
   * Lo que el dato abierto dice del cronograma, aparte de lo que gobierna.
   * Ver `CronogramaAbiertoLicitacion` para por qué va separado.
   *
   * Opcional: lo escribe la corrida, así que los documentos anteriores a este
   * cambio no lo tienen hasta que la corrida los relea.
   */
  cronograma_abierto?: CronogramaAbiertoLicitacion | null
  /**
   * Cola de revisión de gerencia. `null` o ausente = este proceso no está en
   * ella. Ver `RevisionGerencia` y `requiereRevisionGerencia`.
   */
  revision_gerencia?: RevisionGerencia | null

  /**
   * Este proceso es la RE-PUBLICACIÓN de uno que ya estaba, o se le parece
   * tanto que hay que mirarlo. Ausente o `null` = nació limpio.
   *
   * Lo escribe quien crea el documento —el radar o el botón— una sola vez, con
   * la regla de `utils/sigp/republicados.ts`. Nunca se refresca: es historia
   * del nacimiento, igual que `radar`.
   */
  republicacion?: AvisoRepublicacion | null

  /**
   * La última vez que alguien dijo «dejar 10 días más» a un proceso sin fecha
   * de cierre. Desde ahí se vuelve a contar. Ver `motivoSigueAbierto`.
   */
  sin_fecha_revisado?: { por: string; el: Timestamp } | null

  /**
   * Lo que la FUENTE cambió y alguien tiene que ver, en orden: el más reciente
   * primero. Lo escribe la corrida del radar; se guardan los últimos
   * `MAX_AVISOS_FUENTE` y los viejos se caen por el final.
   *
   * Solo se escriben sobre procesos de `ESTADOS_QUE_AVISAN`: en los demás el
   * hecho se refleja sin avisar a nadie (un `detectada` cancelado sale de los
   * trabajables y queda consultable, y eso ya se ve).
   */
  avisos_fuente?: AvisoFuente[] | null

  /**
   * El día (`AAAA-MM-DD`) en que una corrida vio por primera vez el
   * `estado_fuente` que el documento tiene hoy. NO es el día en que la entidad
   * cambió el estado: el dato abierto no lo dice. Sirve para la frase
   * «Cancelado en SECOP · visto el …» y por eso se llama así.
   */
  estado_fuente_visto_en?: string | null
  /** 'YYYY-MM-DD' en que dejó de estar sin publicar. Lo escribe solo el radar. */
  publicado_en_secop_el?: string | null
  /** Respuesta a «¿ya está en SECOP?». La escribe el panel, nunca el radar. */
  confirmacion_secop?: ConfirmacionSecop<Timestamp> | null

  // ── Estado del proceso ──
  estado: EstadoLicitacion
  motivo_descarte: MotivoDescarte | null

  /**
   * LO QUE LA ETIQUETA NO ALCANZA A DECIR (26-dic-2026). Opcional, libre.
   *
   * Los motivos son una lista cerrada porque de eso salen los números: cuántos
   * se dejaron pasar y por qué. Pero «no es el trabajo de NEG» no explica
   * POR QUÉ no lo es, y a los seis meses nadie se acuerda. Acá va esa frase.
   *
   * Nunca reemplaza al motivo —que sigue siendo obligatorio— ni se filtra por
   * él: es para quien abre el proceso y pregunta «¿y éste por qué no?».
   * Ausente en todo documento anterior a esta fecha, y eso está bien: vacío
   * significa «nadie escribió nada», no «no había razón».
   */
  nota_descarte?: string | null

  // ── Resultado (se conoce tarde; null mientras no haya dato) ──
  oferta_neg: number | null
  oferta_ganador: number | null
  ganador: GanadorLicitacion | null
  manifestaciones: number | null
  ofertas_recibidas: number | null

  /**
   * Registro HISTÓRICO importado del registro CM-FT-CPG-26 (sub-bloque 1.3):
   * ~350 procesos de 2022, 2024, 2025 y 2026 que NEG siguió antes de que
   * existiera el módulo. Entran con `origen: 'manual'` y `consecutivo: ''`.
   *
   * La INVARIANTE 6 no aplica cuando esto es `true`: no se retro-numera una
   * serie ISO que no existió. Un Listado Maestro con números inventados hacia
   * atrás es peor que uno que empieza hoy — la serie LIC arranca con la
   * primera licitación nueva.
   *
   * Inmutable: un histórico no se convierte en numerado ni al revés.
   */
  migrado: boolean

  /**
   * Registro de prueba hecho durante la construcción. No sale en la bandeja ni
   * cuenta en ninguna medida. Se marca con un acto de datos, nunca desde la
   * pantalla. Ausente = no es de prueba.
   */
  de_prueba?: boolean

  /**
   * POR QUÉ es de prueba, en palabras: «prueba», «duplicado de la
   * consolidación del 9-dic». Lo escribe el mismo acto que pone `de_prueba`.
   * Sin él la marca dice que algo no cuenta, pero no por qué no cuenta.
   */
  de_prueba_motivo?: string | null

  /**
   * Decisión MANUAL sobre la capacidad semanal (1.4). `null` = la licitación
   * cae donde la deje el orden por fecha de cierre (lo normal).
   *
   * La bandeja solo tiene sitio para `capacidad_semanal` activas. Meter una
   * que quedó fuera obliga a sacar otra — y el intercambio queda escrito en
   * LOS DOS documentos (`intercambio_con` apunta al otro), porque "por qué
   * esta y no aquella" es exactamente la pregunta que nadie recuerda tres
   * meses después.
   */
  capacidad_manual: {
    en_capacidad: boolean
    por: string
    en: Timestamp
    motivo: string
    /** Id de la licitación con la que se intercambió el cupo. */
    intercambio_con: string | null
  } | null

  // ── Trazabilidad ──

  /**

   * TRIAGE DEL RADAR (D3): quién sacó este proceso de la sección del radar,

   * admitiéndolo o descartándolo, y cuándo. `null` en todo lo que no pasó por

   * ese triage — incluidas las licitaciones tecleadas a mano, donde no hay

   * nada que revisar. Distinto de `actualizado_por`, que se mueve con cada

   * escritura y a los dos meses ya no responde quién hizo el triage.

   */

  revisado_por: string | null

  revisado_en: Timestamp | null

  responsable_uid: string
  /**
   * Nombre del responsable — FOTO, igual que `asignada_a_nombre` en Tareas.
   * Existe para pintar la bandeja (861 documentos) sin una lectura de `users`
   * por fila. Si la persona cambia de nombre, queda viejo: mismo trato ya
   * aceptado en Tareas, y la verdad sigue siendo `responsable_uid`.
   *
   * Opcional porque los documentos que ya están en producción no lo tienen.
   */
  responsable_nombre?: string
  /**
   * Procedencia de `responsable_uid`. `null` (o ausente) = SIN ASIGNACIÓN
   * FORMAL, sin importar lo que diga `responsable_uid` — ver
   * `RegistroAsignacion` y `tieneAsignacionFormal()`.
   */
  asignacion_registro?: RegistroAsignacion | null
  creado_por: string
  creado_en: Timestamp
  actualizado_por: string
  actualizado_en: Timestamp
  /** DERIVADA del estado (invariante 2) — la mantienen los builders. */
  activa: boolean
}

// ── Etiquetas (datos puros; los colores son cosa de la UI, no de aquí) ──────

export const MODALIDAD_LICITACION_LABEL: Record<ModalidadLicitacion, string> = {
  minima_cuantia: 'Mínima cuantía',
  menor_cuantia: 'Menor cuantía',
  licitacion_publica: 'Licitación pública',
  seleccion_abreviada: 'Selección abreviada',
  regimen_especial: 'Régimen especial',
  otra: 'Otra',
}

export const ESTADO_LICITACION_LABEL: Record<EstadoLicitacion, string> = {
  detectada: 'Detectada',
  en_evaluacion: 'En evaluación',
  descartada: 'Descartada',
  en_preparacion: 'En preparación',
  manifestada: 'Manifestada',
  presentada: 'Presentada',
  adjudicada: 'Adjudicada',
  perdida: 'Perdida',
  rechazada: 'Rechazada',
  revocada: 'Revocada',
  desierta: 'Desierta',
}

/**
 * El cartel de una re-publicación, enlazado al documento anterior.
 *
 * `de` es el doc id del anterior para que la pantalla lo pueda abrir; `texto`
 * es la frase ya armada, porque quien la arma es quien tiene a la vista el
 * motivo y la fecha con que salió el anterior.
 */
export interface AvisoRepublicacion {
  readonly de: string
  readonly clase: 'republicado' | 'posible_duplicado'
  readonly texto: string
}

// ── Lo que la FUENTE cambió en un proceso que ya es de alguien (27-dic-2026) ──

/**
 * Estados en los que el proceso YA ES DE ALGUIEN: alguien lo admitió y está
 * trabajándolo o ya se comprometió. Un hecho de la fuente —que la entidad
 * cancele, que el cierre se mueva— no se puede aplicar en silencio sobre uno de
 * estos: se avisa, y decide una persona.
 *
 * ── POR QUÉ SON CUATRO Y NO DOS ─────────────────────────────────────────────
 * La instrucción nombró «admitido o en preparación», que en este panel son
 * `en_evaluacion` (admitir pasa a ese estado) y `en_preparacion`. Se incluyen
 * además `manifestada` y `presentada` porque están MÁS adelante en el mismo
 * camino: si NEG ya manifestó o ya presentó la oferta, que la entidad cancele
 * importa más, no menos. Dejarlas fuera sería avisar al que está estudiando y
 * callarle al que ya se comprometió.
 *
 * Fuera quedan: `detectada` (no es de nadie todavía — ese sale de los
 * trabajables y queda consultable), `descartada` (ya salió de juego) y los
 * terminales (ya terminó).
 */
export const ESTADOS_QUE_AVISAN: readonly EstadoLicitacion[] = [
  'en_evaluacion', 'en_preparacion', 'manifestada', 'presentada',
]

/** Qué pasó en la fuente. Vocabulario cerrado: lo que no se cuenta no se mide. */
export type ClaseAvisoFuente = 'cancelado_en_secop' | 'cierre_movido'

/**
 * UN AVISO DE LA FUENTE. Lo escribe la corrida del radar, nunca una persona, y
 * no cambia nada del proceso: es un hecho puesto al lado de una decisión de NEG
 * que sigue en pie.
 */
export interface AvisoFuente {
  readonly clase: ClaseAvisoFuente
  /** La frase, ya armada. Lo que se lee en la pantalla y en el correo. */
  readonly texto: string
  /**
   * El día en que la CORRIDA lo vio (`AAAA-MM-DD`), no el día en que pasó: el
   * dato abierto no dice cuándo se canceló un proceso —se verificó contra las
   * 21 filas canceladas del 27-dic-2026: `fecha_de_ultima_publicaci` viene
   * siempre igual a la de publicación—. Por eso la frase dice «visto el».
   */
  readonly visto_el: string
  /** Quién lo dio por visto, y cuándo. `null` mientras nadie lo atienda. */
  readonly atendido_por?: string | null
  readonly atendido_en?: Timestamp | null
}

/**
 * DAR POR VISTO un aviso de la fuente. No cambia nada del proceso: solo escribe
 * quién se enteró y cuándo. Por índice, porque es lo que la pantalla tiene a la
 * mano y el arreglo es append-only con el más reciente primero.
 *
 * Devuelve `null` —y la pantalla no escribe— si el índice no existe, si ese
 * aviso ya estaba atendido (nadie pisa el nombre del que se enteró primero) o
 * si no hay actor. El arreglo se reescribe COMPLETO porque Firestore no tiene
 * update por posición; lo demás de cada aviso viaja intacto.
 */
export function patchAtenderAvisoFuente(
  l: Pick<Licitacion, 'avisos_fuente'>,
  indice: number, actor: ActorLicitacion, ahora: Timestamp,
) {
  if (!actor.uid.trim()) return null
  const avisos = l.avisos_fuente ?? []
  const aviso = avisos[indice]
  if (aviso === undefined || aviso.atendido_por != null) return null
  const siguiente = avisos.map((a, i) => i === indice
    ? { ...a, atendido_por: actor.uid, atendido_en: ahora } : a)
  return { avisos_fuente: siguiente, ...sello(actor, ahora) }
}

/** ¿Queda algún aviso sin atender? Es la pregunta de la bandeja y de gerencia. */
export function avisosSinAtender(
  l: Pick<Licitacion, 'avisos_fuente'>,
): readonly AvisoFuente[] {
  return (l.avisos_fuente ?? []).filter(a => a.atendido_por == null)
}

export const MOTIVO_DESCARTE_LABEL: Record<MotivoDescarte, string> = {
  SORTEO: 'Sorteo de consolidación',
  LIMITACION_MIPYME: 'Limitación a MiPyme territorial',
  EXPERIENCIA: 'Experiencia no acreditable',
  INDICADORES: 'Indicadores financieros',
  BAJO_PRESUPUESTO: 'Presupuesto no rentable',
  UBICACION: 'Ubicación fuera de cobertura',
  CAPACIDAD: 'Capacidad operativa',

  RUIDO_LEXICO: 'El léxico lo trajo por error',

  FUERA_DE_ALCANCE: 'No es el trabajo de NEG',

  PLAZO_IMPOSIBLE: 'Cierra antes de poder armarlo',

  DUPLICADO: 'Ya estaba por otra vía',

  CANCELADO_EN_LA_FUENTE: 'La entidad canceló el proceso',

  OTRO: 'Otro',
}

/**
 * Por qué el radar lo trajo, en palabras.
 *
 * Solo CUATRO de las siete pueden aparecer en un documento: las otras tres son
 * veredictos `no` y no se persisten. Se etiquetan igual —el tipo las admite y
 * una lectura defensiva no debe quedarse sin texto—, pero no se van a ver.
 */
export const SENAL_LABEL: Record<SenalClasificacion, string> = {
  codigo_en_familia: 'Código de la familia del RUP',
  codigo_en_clase_con_texto: 'Código con adjudicación probada, y el objeto concuerda',
  codigo_en_clase_sin_texto: 'Código con adjudicación probada — el texto no dice nada',
  texto_coincide: 'El objeto coincide con el léxico',
  codigo_en_secundarios: 'Código en categoría secundaria',
  obra_con_codigo_ajeno: 'El código es de otra cosa, el objeto parece obra de NEG',
  codigo_fuera_de_familia: 'Código fuera de la familia',
  codigo_en_clase_excluida: 'Clase fuera del alcance de NEG',
  texto_vetado: 'El objeto habla de algo que NEG no hace',
  sin_codigo_ni_texto: 'Ni código ni texto',
  fuera_de_territorio: 'Fuera del territorio',
  objeto_fuera_de_alcance: 'El objeto es de una familia que NEG no persigue',
  objeto_por_verificar: 'El objeto no permite decidir: hay que leerlo',
}

/**
 * De dónde salió la fecha con la que el proceso se ubica en el tiempo.
 *
 * `ninguna` NO es un detalle técnico: desde el PR #252 la corrida automática
 * excluye esas filas, así que una que lo diga entró por el BARRIDO AUTORIZADO
 * del backlog. La bandeja lo dice con todas las letras porque es lo único que
 * explica por qué esa fila no tiene reloj.
 */
export const ORIGEN_FECHA_LABEL: Record<OrigenFecha, string> = {
  publicacion: 'fecha de publicación',
  recepcion_de_ofertas: 'fecha de recepción de ofertas',
  ninguna: 'sin fecha en el origen',
}

export const MOTIVO_SEMAFORO_LABEL: Record<MotivoSemaforo, string> = {
  MODALIDAD_SIN_HISTORIAL: 'NEG todavía no ha ganado en esta modalidad',
  MENOR_CUANTIA: 'Menor cuantía: hay dos cosas que verificar',
  SORTEO: 'Hay sorteo: presentarse no garantiza que te evalúen',
  LIMITACION_MIPYME: 'Reservado a MiPymes de otra región',
  REQUIERE_LECTURA: 'Hay que leer el pliego para saber',
  MANIFESTACION_SIN_CONFIRMAR: 'Falta la fecha límite de manifestación (está en el portal)',
}

// ── Máquina de estados ───────────────────────────────────────────────────────

/**
 * Transiciones legales SIN distinguir actor (quién puede cada una lo dirán
 * las reglas y los guards de UI, en su bloque).
 *
 * `descartada -> en_evaluacion` es la ÚNICA reapertura del sistema: descartar
 * es reversible porque se descarta con información incompleta. Los cinco
 * estados de resultado son terminales duros — un resultado no se "corrige",
 * y si el proceso revive es otro proceso.
 */
export const TRANSICIONES_LICITACION: Record<EstadoLicitacion, EstadoLicitacion[]> = {
  detectada:      ['en_evaluacion', 'descartada'],
  en_evaluacion:  ['en_preparacion', 'descartada'],
  en_preparacion: ['manifestada', 'presentada', 'descartada'],
  manifestada:    ['presentada', 'descartada', 'revocada'],
  presentada:     ['adjudicada', 'perdida', 'rechazada', 'revocada', 'desierta'],
  descartada:     ['en_evaluacion'],
  adjudicada:     [],
  perdida:        [],
  rechazada:      [],
  revocada:       [],
  desierta:       [],
}

export function puedeTransicionarLicitacion(de: EstadoLicitacion, a: EstadoLicitacion): boolean {
  return (TRANSICIONES_LICITACION[de] ?? []).includes(a)
}

/** Terminal duro: sin salidas. `descartada` NO es terminal (se reabre). */
export const esLicitacionTerminal = (estado: EstadoLicitacion): boolean =>
  TRANSICIONES_LICITACION[estado]?.length === 0

/**
 * Estados que apagan `activa` (invariante 2): los cinco terminales MÁS
 * `descartada`. Descartada no es terminal pero tampoco está en juego — sale
 * de la bandeja de trabajo hasta que alguien la reabra.
 */
export const ESTADOS_INACTIVOS: EstadoLicitacion[] = [
  'descartada', 'adjudicada', 'perdida', 'rechazada', 'revocada', 'desierta',
]

/** `activa` derivada del estado — fuente única para los patch builders. */
export const esLicitacionActiva = (estado: EstadoLicitacion): boolean =>
  !ESTADOS_INACTIVOS.includes(estado)

/**
 * Estados a los que el PORTERO del semáforo rojo bloquea el paso
 * (invariante 3): comprometerse con el proceso cuesta horas. Evaluar y
 * descartar siguen libres — leer para decidir no cuesta nada.
 */
export const ESTADOS_TRAS_PORTERO: EstadoLicitacion[] = [
  'en_preparacion', 'manifestada', 'presentada',
]

/**
 * Estados que EXIGEN consecutivo (invariante 6): los tres de compromiso más
 * los cinco de resultado. Complemento exacto: `detectada`, `en_evaluacion` y
 * `descartada` — los tres de triage, donde todavía no se gastó nada.
 *
 * `descartada` está FUERA a propósito y la implicación va en UN solo sentido:
 * admite el consecutivo vacío (lo normal, se descartó antes de materializar)
 * pero también admite uno asignado (se materializó y después se descartó —
 * el número se conserva).
 */
export const ESTADOS_EXIGEN_CONSECUTIVO: EstadoLicitacion[] = [
  'en_preparacion', 'manifestada', 'presentada',
  'adjudicada', 'perdida', 'rechazada', 'revocada', 'desierta',
]

/** Formato de la serie: LIC-AAAA-NNNN con padding mínimo 4 (extensible). */
export const PATRON_CONSECUTIVO_LIC = /^LIC-\d{4}-\d{4,}$/

export function esConsecutivoLicValido(c: string): boolean {
  return PATRON_CONSECUTIVO_LIC.test(c)
}

// ── Validadores puros de las invariantes ─────────────────────────────────────

/** Invariante 1: descartada <=> motivo_descarte presente. */
export function motivoDescarteConsistente(
  estado: EstadoLicitacion, motivo: MotivoDescarte | null,
): boolean {
  return estado === 'descartada' ? motivo !== null : motivo === null
}

/** Invariante 2: activa es exactamente la negación de "estado inactivo". */
export function activaConsistente(estado: EstadoLicitacion, activa: boolean): boolean {
  return activa === esLicitacionActiva(estado)
}

/**
 * Invariante 3 (portero): ¿el semáforo deja pasar a `destino`?
 * Rojo bloquea los tres estados de compromiso; con override registrado, pasa.
 */
export function porteroPermite(
  l: Pick<Licitacion, 'semaforo' | 'override_manual'>, destino: EstadoLicitacion,
): boolean {
  if (l.semaforo !== 'rojo') return true
  if (!ESTADOS_TRAS_PORTERO.includes(destino)) return true
  return l.override_manual !== null
}

/** Invariante 4: forma mínima auditable de un override. */
export function overrideValido(o: OverrideSemaforo | null): boolean {
  if (o === null) return true
  return o.por.trim() !== '' && o.motivo.trim() !== ''
}

/**
 * Invariante 6: los estados de compromiso y resultado exigen consecutivo.
 * Implicación en UN sentido — los tres de triage no exigen nada, ni vacío ni
 * lleno (una descartada puede conservar el número que quemó).
 *
 * EXCEPCIÓN de los MIGRADOS (1.3): un histórico importado no lleva número
 * porque la serie no existía cuando ocurrió. Ver el campo `migrado`.
 */
export function consecutivoConsistente(
  estado: EstadoLicitacion, consecutivo: string, migrado = false,
): boolean {
  if (migrado) return true
  if (!ESTADOS_EXIGEN_CONSECUTIVO.includes(estado)) return true
  return consecutivo !== ''
}

/** ¿Este destino exige número PARA ESTE documento? (migrado nunca lo exige). */
export function exigeConsecutivo(
  destino: EstadoLicitacion, migrado: boolean,
): boolean {
  return !migrado && ESTADOS_EXIGEN_CONSECUTIVO.includes(destino)
}

/**
 * Invariante 7: `consecutivo` es inmutable una vez asignado. Legales solo dos
 * casos — que no cambie, o la asignación inicial desde `''` con el formato de
 * la serie. Reescribir, limpiar o asignar basura: ilegal.
 */
export function transicionConsecutivoValida(anterior: string, nuevo: string): boolean {
  if (nuevo === anterior) return true
  if (anterior !== '') return false          // reescritura o borrado
  return esConsecutivoLicValido(nuevo)       // asignación inicial
}

/** Las invariantes de forma, juntas — útil para aserciones de test. */
export function licitacionConsistente(l: Licitacion): boolean {
  return motivoDescarteConsistente(l.estado, l.motivo_descarte)
      && activaConsistente(l.estado, l.activa)
      && overrideValido(l.override_manual)
      && consecutivoConsistente(l.estado, l.consecutivo, l.migrado)
}

// ── Derivados (NO se persisten — mismo criterio que `validez_dias`) ─────────

/**
 * Oferta de NEG como % del presupuesto oficial (0–100, convención `pct` de
 * la casa: `iva_pct`, `margen`, `aiu_defaults`). `null` si falta la oferta o
 * el presupuesto no es positivo — jamás una división por cero disfrazada.
 */
export function pctNeg(l: Pick<Licitacion, 'oferta_neg' | 'presupuesto_oficial'>): number | null {
  if (l.oferta_neg === null) return null
  if (l.presupuesto_oficial <= 0) return null
  return (l.oferta_neg / l.presupuesto_oficial) * 100
}

/** Oferta ganadora como % del presupuesto oficial. Mismas guardas. */
export function pctGanador(l: Pick<Licitacion, 'oferta_ganador' | 'presupuesto_oficial'>): number | null {
  if (l.oferta_ganador === null) return null
  if (l.presupuesto_oficial <= 0) return null
  return (l.oferta_ganador / l.presupuesto_oficial) * 100
}

// ── Patch builders puros ─────────────────────────────────────────────────────
// Devuelven `null` si el movimiento no es legal desde el estado actual.
// El timestamp lo pone el caller (Timestamp.now()) para mantenerlos puros.
// Ninguno escribe `activa` a mano: siempre sale de esLicitacionActiva().

/** Quién ejecuta el movimiento (alimenta `actualizado_por`). */
export interface ActorLicitacion {
  uid: string
}

/** Campos de trazabilidad que TODO patch arrastra. */
interface SelloPatch<TS> {
  actualizado_por: string
  actualizado_en: TS
}

/**
 * ── POR QUE `TS` Y NO `Timestamp` ───────────────────────────────────────────
 *
 * El `Timestamp` del SDK cliente y el del Admin SDK son dos tipos DISTINTOS
 * —el del Admin no tiene `toJSON`— y los actos sobre produccion corren con el
 * Admin. Un `Timestamp` nunca se construye aca: lo pone el caller, y a estas
 * funciones les da igual cual de los dos sea porque solo lo copian al patch.
 *
 * La alternativa era un cast en cada acto, y un cast en el borde de una
 * escritura a produccion es exactamente donde no se quiere tener uno: el dia
 * que el tipo cambie de verdad, el cast lo tapa. Es el mismo patron que
 * `sellarParaEscritura<T>` y `fechasATimestamp<T>` en `radarCorrida.ts`.
 *
 * Los callers que declaran `ahora: Timestamp` infieren `TS = Timestamp` y no
 * cambian en nada.
 */
const sello = <TS>(actor: ActorLicitacion, ahora: TS): SelloPatch<TS> => ({
  actualizado_por: actor.uid,
  actualizado_en: ahora,
})

/**

 * SELLO DEL TRIAGE DEL RADAR (D3).

 *

 * Quién sacó un proceso de la sección del radar — admitiéndolo o descartándolo

 * — y cuándo. NO es lo mismo que `actualizado_por`: ese se mueve con cada

 * escritura posterior y a los dos meses ya no dice quién hizo el triage, que es

 * justamente la pregunta ("¿quién metió esto a la semana de alguien?").

 *

 * SOLO se sella cuando el proceso VINO DEL RADAR y está en `detectada`: en una

 * licitación tecleada a mano no hay triage que registrar, y poner "revisada"

 * sobre algo que nadie revisó sería un campo que miente.

 *

 * Quién PUEDE hacerlo no se restringe aquí: cualquiera con

 * `gestionaLicitaciones()`, que es la misma puerta por la que ya lee la

 * colección. No se inventa un dueño que las reglas no pueden sostener, y

 * restringirlo solo en la UI no sería un control — es la lección de SGI/SST.

 * Lo que sí queda es la traza.

 */

function selloTriage<TS>(

  l: DocParaDescartar,

  actor: ActorLicitacion, ahora: TS,

): Partial<{ revisado_por: string; revisado_en: TS }> {

  if (l.estado !== 'detectada' || !llegoSolo(l)) return {}

  return { revisado_por: actor.uid, revisado_en: ahora }

}



/**

 * Avance normal por la máquina de estados. NO cubre `descartada` (la dueña
 * de la invariante 1 es `patchDescartarLicitacion`) ni la reapertura desde
 * descartada (`patchReabrirLicitacion`) — cada invariante tiene un solo
 * dueño, así no hay dos caminos que puedan divergir.
 *
 * Aplica el PORTERO (invariante 3) antes que nada.
 *
 * CONSECUTIVO (invariantes 6 y 7): al avanzar a un estado que lo exige y la
 * licitación todavía no lo tiene, hay que pasarlo en `opciones.consecutivo` y
 * viaja EN EL MISMO PATCH — nunca en una escritura aparte, o existiría un
 * instante con el documento en `en_preparacion` sin número. El caller lo
 * obtiene de la CF `generarConsecutivo('LIC')` justo antes.
 */
export interface FechasCronograma {
  manifestacion?: Timestamp | null
  sorteo?: Timestamp | null
  cierre?: Timestamp | null
}

/**
 * ¿Las fechas van en orden? manifestación ≤ sorteo ≤ cierre.
 *
 * Las ausentes no opinan: un cronograma con sorteo y sin manifestación es
 * perfectamente válido — quiere decir que todavía no se sabe la primera, no
 * que el orden esté mal.
 */
export function ordenCronogramaValido(f: FechasCronograma): boolean {
  const ms = (t: Timestamp | null | undefined) => t?.toMillis?.() ?? null
  const m = ms(f.manifestacion), so = ms(f.sorteo), c = ms(f.cierre)
  if (m !== null && so !== null && m > so) return false
  if (so !== null && c !== null && so > c) return false
  if (m !== null && c !== null && m > c) return false
  return true
}

/**
 * Patch de las fechas del cronograma que una PERSONA escribe.
 *
 * ── POR QUÉ ESTO EXISTE ────────────────────────────────────────
 * El límite de manifestación de interés y la fecha de sorteo NO EXISTEN en
 * datos abiertos — medido sobre 10.421 procesos de 2026. Si alguien las
 * escribe, este documento es el único lugar del mundo donde están.
 *
 * En MENOR CUANTÍA la de manifestación es la que manda: quien no manifestó
 * interes antes del límite no puede presentar oferta, aunque la fecha de cierre
 * siga vigente. El cierre llega a los 9 días (mediana) de publicado el proceso
 * y la puerta se cierra sobre el día 5.
 *
 * Solo toca las claves que vienen en `fechas`: lo que no se menciona no se
 * mueve. `null` explícito SÍ limpia — es una persona diciendo "me equivoqué".
 *
 * ── SE COMPARA POR DÍA, NO POR INSTANTE ────────────────────────
 * El formulario no pide hora: devuelve las 12:00 del día. Si el día es el que
 * ya estaba guardado, nadie cambió nada y se conserva el `Timestamp` original,
 * que puede traer la hora real del plazo (dato abierto). Reescribirlo a las
 * 12:00 puede dejar una fecha MÁS TARDE que el plazo verdadero. El orden
 * también se juzga por día, igual que en el formulario.
 *
 * Si el día de la manifestación sí cambió, pasa a ser lectura de una persona
 * (`'portal'`); si se borró, se borra su procedencia.
 */
export function patchCronogramaManual(
  l: Pick<Licitacion, 'cronograma'>, fechas: FechasCronograma,
  actor: ActorLicitacion, ahora: Timestamp,
) {
  if (!actor.uid.trim()) return null
  const cronograma = { ...l.cronograma }
  const cambiadas: (keyof FechasCronograma)[] = []
  for (const k of ['manifestacion', 'sorteo', 'cierre'] as const) {
    if (!(k in fechas)) continue
    const v = fechas[k] ?? null
    if (diaLocal(cronograma[k]) === diaLocal(v)) continue
    cronograma[k] = v
    cambiadas.push(k)
  }
  if (cambiadas.length === 0) return null
  const porDia = (t: Timestamp | null) => {
    const dia = diaLocal(t)
    return dia === null ? null : { toMillis: () => dia } as Timestamp
  }
  if (!ordenCronogramaValido({
    manifestacion: porDia(cronograma.manifestacion),
    sorteo: porDia(cronograma.sorteo),
    cierre: porDia(cronograma.cierre),
  })) return null
  const registro: RegistroManifestacion | null = cronograma.manifestacion === null
    ? null
    : { por: actor.uid, en: ahora, fuente: 'portal' }
  return {
    cronograma,
    ...(cambiadas.includes('manifestacion') ? { manifestacion_registro: registro } : {}),
    actualizado_por: actor.uid,
    actualizado_en: ahora,
  }
}

/** La medianoche local del día en que cae un `Timestamp`, en milisegundos. */
function diaLocal(t: Timestamp | null | undefined): number | null {
  const ms = t?.toMillis?.()
  return ms === undefined ? null : new Date(ms).setHours(0, 0, 0, 0)
}

export function patchAvanzarLicitacion(
  l: Licitacion, destino: EstadoLicitacion, actor: ActorLicitacion, ahora: Timestamp,
  opciones?: { consecutivo?: string },
) {
  if (destino === 'descartada') return null          // -> patchDescartarLicitacion
  if (l.estado === 'descartada') return null         // -> patchReabrirLicitacion
  if (!puedeTransicionarLicitacion(l.estado, destino)) return null
  if (!porteroPermite(l, destino)) return null       // invariante 3

  const propuesto = opciones?.consecutivo
  const yaTiene = l.consecutivo !== ''
  const exige = exigeConsecutivo(destino, l.migrado)

  // Invariante 7: si ya tiene número, nadie lo reescribe — ni pasando el mismo.
  if (propuesto !== undefined && yaTiene) return null
  // Fuera de los estados que lo exigen no se quema número (contigüidad ISO).
  if (propuesto !== undefined && !exige) return null
  // Invariante 6: el destino lo exige y no hay de dónde sacarlo.
  if (exige && !yaTiene && propuesto === undefined) return null
  // Formato de la serie (invariante 7, asignación inicial).
  if (propuesto !== undefined && !esConsecutivoLicValido(propuesto)) return null

  return {
    estado: destino,
    activa: esLicitacionActiva(destino),             // invariante 2
    motivo_descarte: null,                           // invariante 1
    // Solo aparece en la asignación inicial; si ya lo tenía, ni se toca.

    ...(propuesto !== undefined ? { consecutivo: propuesto } : {}),

    // ADMITIR una fila del radar ES el triage: sale de la sección del radar y

    // entra a competir por el cupo de la semana. Vacio en cualquier otro caso.

    ...selloTriage(l, actor, ahora),

    ...sello(actor, ahora),

  }

}

/**
 * Lo UNICO que hay que saber del documento para descartarlo: en que estado
 * esta y si vino del radar. Estrecho a proposito — asi un acto de limpieza
 * sobre produccion, que lee un documento crudo de Firestore y no un
 * `Licitacion` tipado, puede usar al DUENO de la invariante en vez de armar el
 * patch a mano. Un patch de descarte escrito a mano es una segunda
 * implementacion de la invariante 1, y se equivoca en silencio: la primera
 * version de los actos escribia `fecha_actualizacion` —el nombre que usan
 * `accionMejora` y `asignacion`, no esta coleccion— y se le olvidaba el sello
 * del triage.
 */
export type DocParaDescartar = Pick<Licitacion, 'estado'> & {
  /** Solo se mira si es nulo o no (`esDelRadar`), nunca su contenido. */
  radar?: Partial<ProcedenciaRadar> | null
  /** Ídem (`llegoSolo`). */
  puerta?: object | null
}

/**
 * Descarte con motivo OBLIGATORIO (invariante 1). Legal desde cualquier
 * estado que liste `descartada` como salida; el portero no aplica —
 * descartar nunca está bloqueado.
 */
export function patchDescartarLicitacion<TS>(
  l: DocParaDescartar, actor: ActorLicitacion, ahora: TS, motivo: MotivoDescarte,
  /** La explicación en palabras, opcional. Se recorta y se normaliza acá para
   *  que una cadena de espacios no quede guardada como si fuera una razón. */
  nota?: string,
) {
  if (!puedeTransicionarLicitacion(l.estado, 'descartada')) return null
  if (!MOTIVOS_DESCARTE.includes(motivo)) return null
  const notaLimpia = (nota ?? '').trim()
  return {
    estado: 'descartada' as EstadoLicitacion,
    activa: esLicitacionActiva('descartada'),        // false, invariante 2
    motivo_descarte: motivo,                         // invariante 1
    // El motivo manda; la nota acompaña. SIN nota, la clave NO VIAJA: el acto
    // masivo del radar descarta sin que nadie escriba nada, y escribirle un
    // `null` a cada documento sería tocar cientos de docs para decir «nada».
    // Ausente y null significan lo mismo acá (nadie escribió), y la reapertura
    // sí la limpia explícitamente — ahí sí hay algo viejo que dejó de aplicar.
    ...(notaLimpia !== '' ? { nota_descarte: notaLimpia } : {}),

    // DESCARTAR desde `detectada` tambien es triage. Desde otro estado no:

    // ahi el proceso ya habia sido admitido y revisado por alguien.

    ...selloTriage(l, actor, ahora),

    ...sello(actor, ahora),
  }
}

/** «Dejar 10 días más»: el proceso sin fecha se queda, y desde hoy se recuenta. */
export function patchDejarSinFecha<TS>(
  l: DocParaDescartar, actor: ActorLicitacion, ahora: TS,
) {
  if (!esLicitacionActiva(l.estado)) return null
  return {
    sin_fecha_revisado: { por: actor.uid, el: ahora },
    ...selloTriage(l, actor, ahora),
    ...sello(actor, ahora),
  }
}

/**
 * Reapertura — la única del sistema. Vuelve a `en_evaluacion` y LIMPIA el
 * motivo de descarte (invariante 1: fuera de descartada, motivo === null).
 */
export function patchReabrirLicitacion(
  l: Licitacion, actor: ActorLicitacion, ahora: Timestamp,
) {
  if (l.estado !== 'descartada') return null
  return {
    estado: 'en_evaluacion' as EstadoLicitacion,
    activa: esLicitacionActiva('en_evaluacion'),     // true, invariante 2
    motivo_descarte: null,                           // invariante 1
    // Y la explicación también: describía un descarte que acaba de dejar de
    // ser cierto. Dejarla sería que el proceso reabierto siguiera diciendo
    // «no es el trabajo de NEG» mientras alguien lo trabaja.
    nota_descarte: null,
    ...sello(actor, ahora),
  }
}

/**
 * Override manual del semáforo (invariante 4). `semaforo_anterior` NO lo
 * elige el caller: sale del documento, así no se puede falsear. Exige `por`
 * y `motivo` no vacíos.
 *
 * Un override que MANTIENE el rojo es legítimo y es el caso central del
 * portero: "sé que está en rojo, entro igual y queda escrito por qué".
 */
export function patchOverrideSemaforo(
  l: Licitacion, actor: ActorLicitacion, ahora: Timestamp,
  destino: { semaforo: Semaforo; motivo: string },
) {
  if (!actor.uid.trim()) return null
  if (!destino.motivo.trim()) return null
  if (!SEMAFOROS.includes(destino.semaforo)) return null
  const override: OverrideSemaforo = {
    por: actor.uid,
    en: ahora,
    motivo: destino.motivo.trim(),
    semaforo_anterior: l.semaforo,                   // valor real previo
  }
  return {
    semaforo: destino.semaforo,
    override_manual: override,
    ...sello(actor, ahora),
  }
}

/**
 * CAPTURA OBLIGATORIA AL PRESENTAR (1.4).
 *
 * `presentada` es el único momento en que estos tres datos existen y alguien
 * los tiene a la vista. Si no se piden acá, no se piden nunca — y sin
 * `manifestaciones` no hay `probabilidadSorteo`, sin `ofertas_recibidas` no
 * hay medición de competencia (la hipótesis de v1.1 del registro de
 * versiones), y sin `oferta_neg` no hay `pctNeg`.
 */
export interface DatosPresentacion {
  oferta_neg: number
  manifestaciones: number
  ofertas_recibidas: number
}

/** ¿Están los tres datos y son números sanos? */
export function datosPresentacionCompletos(d: Partial<DatosPresentacion>): boolean {
  const ok = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0
  return ok(d.oferta_neg) && ok(d.manifestaciones) && ok(d.ofertas_recibidas)
}

/**
 * El checklist del pliego, para el gate de la invariante 8.
 *
 * Se pasa EXPLÍCITAMENTE y es OBLIGATORIO a propósito: con un parámetro
 * opcional, olvidarlo dejaría el gate inerte sin que nada avise — una
 * invariante que no se aplica es peor que no tenerla, porque se cita como
 * garantía. El tipo obliga a que cada camino diga con qué checklist presenta.
 */
export interface DatosCumplimiento {
  requisitos: readonly Pick<Requisito, 'estado'>[]
  /** Presentarse a sabiendas, con motivo escrito. Ver `puedePresentar`. */
  override?: OverrideCumplimiento | null
}

/**
 * Transición a `presentada` CON la captura y CON el gate de cumplimiento.
 * Sin los tres datos, o con el checklist abierto, devuelve `null` — el botón
 * de la UI se deshabilita con los mismos predicados, así que cada regla vive
 * en un solo lugar.
 */
export function patchPresentarLicitacion(
  l: Licitacion, actor: ActorLicitacion, ahora: Timestamp,
  datos: Partial<DatosPresentacion>,
  cumplimiento: DatosCumplimiento,
) {
  if (!puedeTransicionarLicitacion(l.estado, 'presentada')) return null
  if (!porteroPermite(l, 'presentada')) return null
  if (!datosPresentacionCompletos(datos)) return null
  // Invariante 8 — el checklist manda.
  if (!puedePresentar(cumplimiento.requisitos, cumplimiento.override)) return null
  // `presentada` exige consecutivo (invariante 6): debe venir de en_preparacion
  // o manifestada, que ya lo tienen. Un migrado está exento.
  if (exigeConsecutivo('presentada', l.migrado) && l.consecutivo === '') return null

  return {
    estado: 'presentada' as EstadoLicitacion,
    activa: esLicitacionActiva('presentada'),
    motivo_descarte: null,
    oferta_neg: datos.oferta_neg!,
    manifestaciones: datos.manifestaciones!,
    ofertas_recibidas: datos.ofertas_recibidas!,
    ...sello(actor, ahora),
  }
}

/** Cierre con resultado conocido: exige quién ganó y con cuánto. */
export interface DatosResultado {
  oferta_ganador: number
  ganador: GanadorLicitacion
}

export function datosResultadoCompletos(d: Partial<DatosResultado>): boolean {
  const monto = typeof d.oferta_ganador === 'number'
    && Number.isFinite(d.oferta_ganador) && d.oferta_ganador >= 0
  return monto && !!d.ganador && d.ganador.nombre.trim() !== ''
}

/**
 * Cierre en `adjudicada` o `perdida`. Ambos exigen saber quién ganó y con
 * cuánto — incluso el propio: sin `oferta_ganador` no hay `pctGanador`, y sin
 * eso el histórico no sirve para calibrar nada.
 *
 * Los otros tres terminales (rechazada, revocada, desierta) NO pasan por acá:
 * en ellos no hubo ganador que registrar. Van por `patchAvanzarLicitacion`.
 */
export function patchCerrarConResultado(
  l: Licitacion, destino: 'adjudicada' | 'perdida',
  actor: ActorLicitacion, ahora: Timestamp, datos: Partial<DatosResultado>,
) {
  if (!puedeTransicionarLicitacion(l.estado, destino)) return null
  if (!datosResultadoCompletos(datos)) return null
  return {
    estado: destino as EstadoLicitacion,
    activa: esLicitacionActiva(destino),
    motivo_descarte: null,
    oferta_ganador: datos.oferta_ganador!,
    ganador: {
      nombre: datos.ganador!.nombre.trim(),
      nit: (datos.ganador!.nit ?? '').trim(),
    },
    ...sello(actor, ahora),
  }
}

/** Resultado del motor puro (`utils/sigp/semaforo.ts`), sin importarlo. */
export interface ResultadoSemaforoLicitacion {
  semaforo: Semaforo
  motivos: MotivoSemaforo[]
  version: string
}

/**
 * Declaración EXPLÍCITA de cambio de criterio (invariante 5). Obligatoria
 * cuando la versión del motor difiere de la guardada; prohibida cuando
 * coincide (afirmar un cambio que no ocurre también es ruido de auditoría).
 */
export interface CambioDeVersionSemaforo {
  motivo: string
  /** Debe coincidir con el `semaforo_version` real del documento. */
  version_anterior: string
}

/**
 * Recálculo del semáforo (invariante 5).
 *
 *  - MISMA versión: se refresca valor, motivos y fecha. `semaforo_version`
 *    NO aparece en el patch — la prueba de que no se mutó.
 *  - VERSIÓN DISTINTA: se exige `cambio` con motivo no vacío y
 *    `version_anterior` igual al valor real del documento. Sin eso devuelve
 *    `null`: un criterio nuevo jamás entra como efecto colateral.
 *
 * NO toca `override_manual`: una decisión humana no se borra sola. El
 * override queda como registro del acto que fue, con el `semaforo_anterior`
 * que era cierto en su momento.
 */
export function patchRecalcularSemaforo<TS>(
  l: Pick<Licitacion, 'semaforo_version'>,
  r: ResultadoSemaforoLicitacion, ahora: TS,
  cambio?: CambioDeVersionSemaforo,
) {
  const mismaVersion = r.version === l.semaforo_version

  if (mismaVersion) {
    if (cambio) return null                          // no hay cambio que declarar
    return {
      semaforo: r.semaforo,
      semaforo_motivos: r.motivos,
      semaforo_calculado_en: ahora,
      // semaforo_version deliberadamente AUSENTE (invariante 5)
    }
  }

  if (!cambio) return null                           // invariante 5
  if (!cambio.motivo.trim()) return null
  if (cambio.version_anterior !== l.semaforo_version) return null

  return {
    semaforo: r.semaforo,
    semaforo_motivos: r.motivos,
    semaforo_calculado_en: ahora,
    semaforo_version: r.version,                     // acto explícito
  }
}

// ── v1.2 · LA MANIFESTACIÓN DE INTERÉS Y LA COLA DE GERENCIA ──────────────

/**
 * REGISTRA LA FECHA LÍMITE DE MANIFESTACIÓN, leída del portal.
 *
 * Escribe DOS cosas y por eso es un solo acto: la fecha en el cronograma y su
 * procedencia en `manifestacion_registro`. Separarlos permitiría una fecha sin
 * autor, que es el estado que este campo existe para evitar.
 *
 * NO valida que la fecha sea futura, y es deliberado: una fecha límite ya
 * pasada es justamente lo que hay que poder registrar para que el proceso
 * quede clasificado como lo que es. Rechazarla obligaría a mentir o a
 * descartar sin saber.
 *
 * Re-registrar SE PERMITE (el portal corrige fechas): sobrescribe autor y
 * fecha del registro, que es la traza de que alguien la volvió a mirar.
 */
export function patchRegistrarManifestacion(
  l: Pick<Licitacion, 'cronograma'>,
  actor: ActorLicitacion, ahora: Timestamp, limite: Timestamp,
) {
  if (!actor.uid.trim()) return null
  if (limite == null) return null
  const registro: RegistroManifestacion = {
    por: actor.uid,
    en: ahora,
    fuente: 'portal',
  }
  return {
    cronograma: { ...l.cronograma, manifestacion: limite },
    manifestacion_registro: registro,
    ...sello(actor, ahora),
  }
}

export interface CorreccionManifestacion {
  /** La fecha que había antes de corregir. */
  anterior: Timestamp
  /** Quién había registrado esa fecha; `null` si no quedó escrito. */
  registrada_por: string | null
  por: string
  por_nombre: string
  en: Timestamp
}

/**
 * CORRIGE una fecha de manifestación mal escrita, o la quita (`null`).
 *
 * Solo gerencia: una fecha pasada saca el proceso del Radar, así que cambiarla
 * lo devuelve. El valor anterior queda en `correcciones_manifestacion`.
 * Sin fecha registrada no hay nada que corregir: eso es registrarla.
 */
export function patchCorregirManifestacion(
  l: Pick<Licitacion, 'cronograma' | 'manifestacion_registro' | 'correcciones_manifestacion'>,
  actor: ActorLicitacion & { rol: string, nombre: string },
  ahora: Timestamp, limite: Timestamp | null,
) {
  if (!actor.uid.trim() || !ROLES_CIERRA_REVISION_GERENCIA.includes(actor.rol as Rol)) return null
  const anterior = l.cronograma.manifestacion
  if (anterior == null) return null
  if (diaLocal(anterior) === diaLocal(limite)) return null
  const registro: RegistroManifestacion | null = limite === null
    ? null
    : { por: actor.uid, en: ahora, fuente: 'portal' }
  return {
    cronograma: { ...l.cronograma, manifestacion: limite },
    manifestacion_registro: registro,
    correcciones_manifestacion: [...(l.correcciones_manifestacion ?? []), {
      anterior,
      registrada_por: l.manifestacion_registro?.por ?? null,
      por: actor.uid,
      por_nombre: actor.nombre,
      en: ahora,
    }],
    ...sello(actor, ahora),
  }
}

/**
 * JUSTIFICA un proceso que cayó en la cola de revisión de gerencia.
 *
 * Cualquiera del módulo puede justificar —quien sabe qué pasó suele ser quien
 * lo trabajó—, pero justificar NO cierra: `revisada_por` nace en `null` y solo
 * gerencia lo llena (`patchMarcarRevisadaGerencia`). Que sean dos actos de dos
 * personas es el punto de la cola.
 *
 * Justificación vacía o en blanco → `null`. Una cola que se puede vaciar con
 * un texto vacío no mide nada.
 */
export function patchJustificarRevisionGerencia(
  actor: ActorLicitacion, ahora: Timestamp, justificacion: string,
) {
  if (!actor.uid.trim()) return null
  const texto = justificacion.trim()
  if (!texto) return null
  const revision: RevisionGerencia = {
    justificacion: texto,
    por: actor.uid,
    en: ahora,
    revisada_por: null,
    revisada_en: null,
  }
  return { revision_gerencia: revision, ...sello(actor, ahora) }
}

/**
 * GERENCIA DA POR REVISADO. Las dos condiciones son duras y están acá, en
 * código puro, no solo en la UI:
 *
 *  1. tiene que haber JUSTIFICACIÓN previa — sin eso no hay nada que revisar
 *     y cerrar sería producir el mismo silencio que la cola vino a romper;
 *  2. tiene que marcarla GERENCIA (`ROLES_CIERRA_REVISION_GERENCIA`).
 *
 * Idempotente al revés: si ya está revisada, devuelve `null` en vez de pisar
 * la marca de quien la revisó primero.
 */
export function patchMarcarRevisadaGerencia(
  l: Pick<Licitacion, 'revision_gerencia'>,
  actor: ActorLicitacion & { rol: string }, ahora: Timestamp,
) {
  if (!actor.uid.trim()) return null
  if (!ROLES_CIERRA_REVISION_GERENCIA.includes(actor.rol as Rol)) return null
  const r = l.revision_gerencia
  if (!r || !r.justificacion.trim()) return null
  if (r.revisada_por != null) return null
  return {
    revision_gerencia: { ...r, revisada_por: actor.uid, revisada_en: ahora },
    ...sello(actor, ahora),
  }
}

// ── La asignación del responsable (Cambio A, 26-dic-2026) ──────────────────

/**
 * ¿Hay una decisión de asignación registrada sobre este proceso?
 *
 * Esta es la pregunta que la UI debe hacer, NO `responsable_uid !== ''`.
 * El motivo está completo en `RegistroAsignacion`: el campo viejo trae el uid
 * de quien corrió la importación en los históricos, así que leerlo como
 * "responsable" haría que cientos de procesos afirmen tener dueño cuando nadie
 * los repartió. Sin registro no hay asignación, aunque el campo venga lleno.
 */
export const tieneAsignacionFormal = (
  l: Pick<Licitacion, 'asignacion_registro'>,
): boolean => l.asignacion_registro != null

/**
 * ASIGNAR el responsable de un proceso.
 *
 * Un acto, un `update`, cinco campos. Devuelve `null` —y la UI no escribe— en
 * todos los casos en que la asignación no tendría sentido o la regla la
 * rechazaría de todos modos; un patch que el servidor va a devolver con 403 es
 * un botón muerto, y este builder existe para no tenerlo.
 *
 * ── LO QUE RECHAZA, Y POR QUÉ CADA UNO ──────────────────────────────
 *  · actor sin uid → no hay con qué firmar el registro.
 *  · actor sin rol de asignación → espejo exacto de `asignaLicitacion()` en
 *    las reglas. Si esto no estuviera, un comercial se auto-asignaría desde la
 *    consola del navegador y el reparto dejaría de repartir.
 *  · asignado sin uid → "asignar a nadie" no es quitar el responsable; quitar
 *    es otro acto y todavía no existe (ver abajo).
 *  · asignado cuyo rol NO ve el módulo → una asignación rota: la tarea
 *    llevaría a una ruta que `ProtectedRoute` le rebota.
 *  · proceso TERMINAL → repartir una perdida o una adjudicada es ruido; ya no
 *    hay trabajo que hacer. `descartada` SÍ se puede asignar a propósito:
 *    no es terminal, se reabre, y alguien tiene que mirarla para reabrirla.
 *  · RE-ASIGNAR A LA MISMA PERSONA que ya está formalmente asignada → `null`.
 *    No es un error, es un no-op: evita un write y un registro nuevo que
 *    movería la fecha de la decisión sin que nadie haya decidido nada.
 *
 * QUITAR el responsable no está implementado a propósito. Sería un acto con su
 * propia pregunta sin responder —¿el registro se borra, dejando el proceso como
 * si nunca se hubiera repartido, o se conserva diciendo quién lo soltó?— y
 * contestarla a la ligera destruye justo la traza que este bloque viene a
 * construir. Reasignar a otra persona cubre el caso real.
 */
export function patchAsignarResponsable(
  l: Pick<Licitacion, 'estado' | 'responsable_uid' | 'asignacion_registro'>,
  actor: ActorLicitacion & { rol: string; nombre: string },
  asignado: { uid: string; nombre: string; rol: string },
  ahora: Timestamp,
) {
  if (!actor.uid.trim()) return null
  if (!ROLES_ASIGNA_LICITACION.includes(actor.rol as Rol)) return null
  if (!asignado.uid.trim()) return null
  if (!esAsignableALicitacion(asignado.rol)) return null
  if (esLicitacionTerminal(l.estado)) return null
  if (asignado.uid === l.responsable_uid && tieneAsignacionFormal(l)) return null
  const registro: RegistroAsignacion = {
    por: actor.uid,
    por_nombre: actor.nombre,
    en: ahora,
  }
  return {
    responsable_uid: asignado.uid,
    responsable_nombre: asignado.nombre,
    asignacion_registro: registro,
    ...sello(actor, ahora),
  }
}
