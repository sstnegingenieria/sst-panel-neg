/**
 * Bandeja de licitaciones (1.4) — secciones, orden y capacidad semanal.
 *
 * PURO: sin Firestore, sin React. La página persiste EXACTAMENTE lo que
 * devuelven los planificadores de acá; no improvisa writes.
 *
 * La idea de fondo: la bandeja no es una lista, es una COLA CON TOPE. Karen
 * no puede armar veinte propuestas a la semana, así que mostrar veinte
 * "activas" en igualdad de condiciones es mentirle al que mira. Lo que excede
 * el tope se muestra igual —abajo y atenuado— porque esconderlo sería peor:
 * el trabajo que no cabe sigue existiendo.
 */
import type {
  EstadoFuenteSecop, EstadoLicitacion, Licitacion, SenalClasificacion, Semaforo,
  Timestamp,
} from '../../types/sigp/licitacion'
import {
  ESTADOS_FUENTE_DETENIDOS, esDelRadar, esLicitacionTerminal, llegoSolo,
  ESTADOS_TRAS_PORTERO, tieneAsignacionFormal,
} from '../../types/sigp/licitacion'
import { avisosSinAtender } from '../../types/sigp/licitacion'
import type { AvisoFuente } from '../../types/sigp/licitacion'
import { diasHabilesEntre, evaluarVentana, isoLocal } from './ventanaLicitacion'
// La misma frase de fecha que usa el cartel de re-publicación: una sola forma
// de escribir un día en palabras en todo el módulo.
import { diaEnPalabras } from './republicados'
import { sinRecibirOfertas } from './faseSecop'
import type { SinOfertas } from './faseSecop'
import { ETIQUETA_FUERA_DE_ZONA, esZonaPrincipal } from './semaforo'
import {
  demasiadoSinPublicar, sinConfirmarEnSecop, situacionEnSecop,
} from './publicacionSecop'

/** Licitación con su id de documento (lo que consume la UI). */
export type LicitacionConId = Licitacion & { id: string }

export type SeccionBandeja =
  | 'radar' | 'activas' | 'descartadas' | 'cerradas'
  /**
   * NO es una pestaña: es el cajón de lo que la bandeja NO muestra.
   *
   * Existe como valor de `seccionDe` —en vez de devolver `null`— para que el
   * conteo siga siendo total y auditable: todo documento cae en exactamente
   * una sección, y la suma de las cinco da la colección entera. Lo que la
   * bandeja pinta es `SECCIONES_BANDEJA`, que deliberadamente lo deja fuera.
   */
  | 'fuera_de_bandeja'
  /**
   * Lo del radar que se venció sin que nadie lo tomara. Tampoco es pestaña: se
   * llega por un enlace y solo lo ve gerencia (ver `repartirVencidas`).
   */
  | 'vencidas'
  /**
   * La ENTIDAD lo canceló (o lo suspendió) y nadie de NEG lo había tomado.
   * Tampoco es pestaña: sale de los trabajables y queda CONSULTABLE por un
   * enlace, con la frase que dice desde cuándo se sabe (27-dic-2026).
   *
   * No se descarta solo: `descartada` exige un motivo del vocabulario cerrado y
   * elegirlo es de una persona. Mientras tanto el proceso no estorba la cola.
   */
  | 'canceladas'

/**
 * Las pestañas QUE SE PINTAN. El radar va PRIMERO: es la cola de entrada, lo
 * que todavía no es de nadie.
 *
 * `fuera_de_bandeja` no está acá a propósito (ver el tipo).
 */
export const SECCIONES_BANDEJA: SeccionBandeja[] = [
  'radar', 'activas', 'descartadas', 'cerradas',
]

/**
 * ── POR QUÉ YA NO HAY CAJÓN DE «PISTA SECUNDARIA» (26-dic-2026) ─────────────
 *
 * El cajón nació para rescatar telecom: procesos cuyo código principal no es
 * de NEG pero que declaran trabajo nuestro en una categoría secundaria Y cuyo
 * objeto habla el idioma del oficio. La primera semana en producción dijo
 * otra cosa: de los seis primeros documentos —interventorías, reparaciones
 * locativas, ferretería, una ruta sanitaria— NINGUNO era telecom; son obra
 * civil mal codificada, que es trabajo real de NEG.
 *
 * Esa medición es justamente el argumento para borrar el cajón. Al comercial
 * no le interesa CÓMO lo captó el radar: le interesa si lo puede trabajar. Una
 * cola aparte obliga a aprender dos pantallas para el mismo trabajo y, peor,
 * sugiere que lo de adentro vale menos — cuando lo medido dice lo contrario.
 * Entran al Radar normal, con el mismo orden, las mismas acciones y el mismo
 * contador; si uno no es trabajable, se descarta con su motivo.
 *
 * LA SEÑAL NO SE BORRA: `radar.senal === 'codigo_en_secundarios'` sigue en el
 * dato. Deja de dirigir la VISTA y queda para medir —cuántos de estos se
 * trabajan y cuántos se descartan— que es para lo que sirve de verdad.
 *
 * ── POR QUÉ TAMPOCO HAY «DEL REGISTRO ANTERIOR» ─────────────────────────────
 * Ver el bloque largo bajo `seccionDe`: el panel es para trabajar, y lo que
 * vino del Excel no es trabajo. Sigue en la base, marcado, intacto.
 */
export const SECCION_LABEL: Record<SeccionBandeja, string> = {
  radar: 'Radar',
  activas: 'Activas',
  descartadas: 'Descartadas',
  cerradas: 'Cerradas',
  fuera_de_bandeja: 'Fuera de la bandeja (no se muestra)',
  vencidas: 'Se vencieron',
  canceladas: 'Cancelados en SECOP',
}

/** Tope por defecto si `configuracion/licitaciones` no existe todavía. */
export const CAPACIDAD_SEMANAL_DEFAULT = 5

/**
 * Sección de una licitación.
 *
 * `descartada` va a su propia sección (no es "cerrada": se reabre, y su
 * motivo es lo que se quiere poder filtrar). Los cinco terminales duros son
 * "cerradas". Todo lo demás está en juego.
 *
 * ── LA PROCEDENCIA DECIDE, NO EL ESTADO (D1) ────────────────────────────────
 * Una `detectada` QUE TRAJO EL RADAR va a `radar`; una `detectada` tecleada a
 * mano se queda en `activas`, porque alguien la escribió a propósito.
 *
 * El daño que esto repara estaba medido: `repartirPorCapacidad` recibe las
 * `activas`, y las filas del radar nacen con `capacidad_manual: null`, así que
 * entraban a competir, se ordenaban por fecha de cierre y **empujaban fuera del
 * cupo semanal a licitaciones reales de Karen**. Un radar que le reordena la
 * semana a quien debía ayudar no es un radar. Sacarlas de `activas` es lo único
 * que lo arregla: un filtro cambia lo que se ve, no lo que compite.
 *
 * `radar` es OPCIONAL en el parámetro a propósito: los ~350 del registro
 * histórico no tienen el campo, y su ausencia significa "no vino del radar" —
 * la misma convención que `esDelRadar`. Así un caller que solo conoce el estado
 * sigue funcionando y cae del lado seguro.
 */
export function seccionDe(
  l: Pick<Licitacion, 'estado'>
    & Partial<Pick<Licitacion,
      'radar' | 'migrado' | 'de_prueba' | 'cronograma' | 'fase_actual' | 'estado_fuente'
      | 'origen' | 'url_proceso' | 'id_secop' | 'confirmacion_secop' | 'puerta'>>,
  hoy: string = isoLocal(new Date()),
): SeccionBandeja {
  // ── `migrado` SE EVALÚA PRIMERO, y el orden es el cambio (26-dic-2026) ─────
  // Antes esta línea estaba al final, así que un histórico `descartada` caía en
  // Descartadas y uno `perdida` en Cerradas: la marca solo sacaba de Activas lo
  // que no fuera ninguna de las dos. Ahora lo anterior al panel no aparece en
  // NINGUNA pestaña, que es lo que se pidió, y por eso la condición tiene que
  // ir antes que los dos terminales.
  if (l.migrado === true || l.de_prueba === true) return 'fuera_de_bandeja'
  if (l.estado === 'descartada') return 'descartadas'
  if (esLicitacionTerminal(l.estado)) return 'cerradas'
  // Los de `codigo_en_secundarios` entran al Radar NORMAL: la señal sigue en el
  // dato, pero no parte la cola en dos (ver `SECCION_LABEL`).
  if (l.estado === 'detectada' && llegoSolo(l)) {
    // ── CANCELADO EN SECOP, antes que vencido (27-dic-2026) ─────────────────
    // Un proceso que la entidad canceló no es trabajable, y el motivo por el
    // que salió de la cola importa: «lo cancelaron» explica más que «nadie lo
    // tomó», y además es cierto aunque todavía no se hubiera vencido. Medido:
    // 16 en producción seguían en la cola como si estuvieran vivos.
    if (canceladoEnLaFuente(l)) return 'canceladas'
    // Lo vencido sale del Radar y de su contador: el Radar es lo que todavía
    // se puede alcanzar. No se borra ni cambia de estado: cambia de vista.
    // Con la publicación en duda, las fechas son las previstas: no sacan a
    // nadie del Radar hasta que alguien confirme.
    if (sinConfirmarEnSecop(l)) return 'radar'
    return l.cronograma && fechaDeVencimiento({ ...l, cronograma: l.cronograma }, hoy) !== null
      ? 'vencidas' : 'radar'
  }
  return 'activas'
}

/** La fuente dice que este proceso está detenido (cancelado o suspendido). */
export function canceladoEnLaFuente(
  l: Partial<Pick<Licitacion, 'estado_fuente'>>,
): boolean {
  return l.estado_fuente != null && ESTADOS_FUENTE_DETENIDOS.includes(l.estado_fuente)
}

/**
 * «Cancelado en SECOP · visto el 28 de diciembre de 2026», para la fila y el
 * detalle. Dice «visto el» y no «cancelado el» porque es la verdad: el dato
 * abierto no trae la fecha de la cancelación —verificado contra las 21 filas
 * canceladas del 27-dic-2026—, solo el estado. Sin fecha guardada, la frase va
 * sin ella antes que con un «el undefined».
 */
export function fraseCanceladoEnSecop(
  l: Partial<Pick<Licitacion, 'estado_fuente' | 'estado_fuente_visto_en'>>,
): string {
  if (!canceladoEnLaFuente(l)) return ''
  const que = l.estado_fuente === 'suspendido' ? 'Suspendido' : 'Cancelado'
  const cuando = diaEnPalabras(l.estado_fuente_visto_en)
  return cuando === null
    ? `${que} en SECOP` : `${que} en SECOP · visto el ${cuando}`
}

/**
 * LOS PROCESOS CON AVISOS DE LA FUENTE SIN ATENDER, el más reciente primero.
 *
 * No filtra por asignación A PROPÓSITO: el aviso es «visible y a gerencia», y
 * gerencia no tiene procesos asignados. Filtrar por responsable dejaría
 * justamente a quien tiene que enterarse sin ver nada.
 */
export function conAvisosSinAtender(
  ls: LicitacionConId[],
): { licitacion: LicitacionConId; avisos: readonly AvisoFuente[] }[] {
  return ls
    .map(l => ({ licitacion: l, avisos: avisosSinAtender(l) }))
    .filter(x => x.avisos.length > 0)
    .sort((a, b) => (b.avisos[0].visto_el).localeCompare(a.avisos[0].visto_el))
}

export type DatosSinOfertas = Pick<Licitacion, 'cronograma'>
  & Partial<Pick<Licitacion, 'radar' | 'fase_actual' | 'estado_fuente'>>

/** Proyecto de pliego o borrador: todavía no hay a qué presentarse. */
export function sinOfertasAun(l: DatosSinOfertas, hoy: string): SinOfertas | null {
  return sinRecibirOfertas({
    fase_actual: l.fase_actual,
    radar: l.radar,
    estado_fuente: l.estado_fuente,
    cierre_iso: cierreIsoDe(l),
  }, hoy)
}

/**
 * La fecha con la que un proceso se venció, o `null` si sigue vivo.
 *
 * Cuentan dos: el cierre de ofertas y la manifestación de interés que alguien
 * haya escrito. La primera que pasó es la que lo sacó: sin manifestar a
 * tiempo, el cierre ya no sirve de nada. El día del límite todavía está vivo.
 */
export function fechaDeVencimiento(
  l: DatosSinOfertas, hoy: string,
): { fecha: string; por: 'manifestacion' | 'cierre' } | null {
  const manif = l.cronograma.manifestacion?.toDate?.()
  const candidatas: { fecha: string; por: 'manifestacion' | 'cierre' }[] = []
  if (manif) candidatas.push({ fecha: isoLocal(manif), por: 'manifestacion' })
  const cierre = cierreIsoDe(l)
  // Una fecha provisional no vence a nadie (ver `faseSecop.ts`).
  if (cierre && sinOfertasAun(l, hoy) === null) candidatas.push({ fecha: cierre, por: 'cierre' })
  return candidatas
    .filter(c => c.fecha < hoy)
    .sort((a, b) => a.fecha.localeCompare(b.fecha))[0] ?? null
}

/** Desde cuándo «Se vencieron» cuenta, si la configuración no dice otra cosa. */
export const FECHA_ENTREGA_DEFAULT = '2027-01-04'

/** Sanea la fecha de configuración: cualquier otra cosa cae al valor por defecto. */
export function fechaEntregaValida(v: unknown): string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
    ? v
    : FECHA_ENTREGA_DEFAULT
}

export interface FilaVencida {
  l: LicitacionConId
  fecha: string
  por: 'manifestacion' | 'cierre'
  /** `true` si ya estaba vencido el día en que entró al panel. */
  llego_vencido: boolean
}

export interface RepartoVencidas {
  /** Desde la entrega: el radar los trajo tarde. */
  llegaron: FilaVencida[]
  /** Desde la entrega: hubo tiempo y nadie los trabajó. */
  esperando: FilaVencida[]
  /** Vencidos antes de la entrega: se consultan aparte y no se le cargan a nadie. */
  anteriores: FilaVencida[]
}

/** Arma la vista «Se vencieron». Recibe cualquier lista: filtra ella misma. */
export function repartirVencidas(
  ls: readonly LicitacionConId[], hoy: string, fechaEntrega: string,
): RepartoVencidas {
  const out: RepartoVencidas = { llegaron: [], esperando: [], anteriores: [] }
  for (const l of ls) {
    if (seccionDe(l, hoy) !== 'vencidas') continue
    const v = fechaDeVencimiento(l, hoy)
    if (!v) continue
    const creado = l.creado_en?.toDate?.()
    const fila: FilaVencida = {
      l, ...v, llego_vencido: creado ? v.fecha < isoLocal(creado) : false,
    }
    if (v.fecha < fechaEntrega) out.anteriores.push(fila)
    else if (fila.llego_vencido) out.llegaron.push(fila)
    else out.esperando.push(fila)
  }
  const reciente = (a: FilaVencida, b: FilaVencida) =>
    b.fecha.localeCompare(a.fecha) || a.l.numero_proceso.localeCompare(b.l.numero_proceso, 'es')
  out.llegaron.sort(reciente)
  out.esperando.sort(reciente)
  out.anteriores.sort(reciente)
  return out
}

/**
 * ¿Hay que pedirle a alguien que mire en SECOP si todavía se puede manifestar?
 *
 * Toda menor cuantía del radar SIN fecha de manifestación.
 *
 * Desde el 27-dic-2026 el radar la trae del dato abierto (`f3ev-294c`), así que
 * esta marca dejó de ser lo normal y pasó a ser la excepción: queda solo cuando
 * la fuente no la trae o sus filas se contradicen. Esa es justamente la regla
 * —la marca aparece cuando NO hay fecha— y por eso la condición no cambió.
 */
export function pideVerificarManifestacion(
  l: Pick<Licitacion, 'estado' | 'modalidad' | 'cronograma'>,
): boolean {
  return l.estado === 'detectada' && l.modalidad === 'menor_cuantia'
    && l.cronograma.manifestacion == null
}

export const TEXTO_ALCANZABLE = {
  pliego: 'Proyecto de pliego: aún no recibe ofertas',
  cierre_provisional: 'Cierre provisional',
  verificar_continua: 'Verificar en SECOP si continúa',
  verificar_manifestacion: 'Verifica en SECOP si todavía se puede manifestar interés',
  sin_fecha: 'Sin fecha: verificar en SECOP',
  llegaron: 'Llegaron vencidos',
  llegaron_detalle: 'El radar los trajo cuando ya no había nada que hacer.',
  esperando: 'Se vencieron esperando',
  esperando_detalle: 'Hubo tiempo y nadie los trabajó.',
  anteriores: 'Vencidos antes de la entrega',
} as const

/**
 * ── POR QUÉ LO ANTERIOR AL PANEL SALE DE TODAS LAS PESTAÑAS (26-dic-2026) ───
 *
 * Decisión de Giovanny: el panel es para TRABAJAR. Lo que vino del Excel no es
 * trabajo — es material para decidir mejor cuando se vaya a ofertar algo
 * parecido— y mezclarlo con la cola le quita tiempo al comercial.
 *
 * La pestaña «Del registro anterior» existió para decir la verdad sobre esos
 * documentos (vinieron de un registro que no guardaba desenlaces) sin
 * inventarles uno. Eso sigue siendo cierto y sigue sin escribirse: **no se
 * borra ni se modifica ningún dato**. Los 372 siguen en la base con su marca,
 * su estado y su historia; lo único que cambia es que la bandeja no los pinta.
 * Tendrán su propio lugar —un histórico consultable—, que es donde ese dato
 * sirve.
 *
 * Tampoco hay interruptor «incluir registro anterior»: un filtro que se puede
 * encender deja la cola a un clic de volver a llenarse de lo que no es trabajo,
 * y obliga a explicar en cada pantalla qué está viendo quien lo encendió.
 *
 * Consecuencia conocida y aceptada: **Cerradas arranca vacía.** Lo cerrado que
 * había era justamente histórico. Se dice con un texto, no con una lista.
 */

/**
 * ── POR QUÉ LAS MIGRADAS SALEN DE ACTIVAS ───────────────────────────────────
 *
 * Medido el 14-nov-2026: Activas tenía 39 documentos y **38 eran del registro
 * histórico**. Karen abría su cola de trabajo y 38 de 39 cosas no eran trabajo.
 *
 * No caían ahí por un dato malo: caían POR DESCARTE. Una histórica
 * `manifestada` no está descartada, no es terminal y no es del radar, así que
 * la última línea de `seccionDe` se la quedaba.
 *
 * Y están todas muertas: **37 de las 38 ya pasaron su fecha de cierre**,
 * ninguna tiene cierre futuro, y la más reciente cerró el 1-sep-2026 — diez
 * semanas antes de medirlo.
 *
 * ── POR QUÉ UN FILTRO Y NO UN ACTO DE DATOS ─────────────────────────────────
 *
 * La alternativa era cerrarlas en producción con un estado y un motivo. No se
 * puede hacer con honestidad: 16 están `manifestada` y 4 `presentada` — **NEG
 * participó y no sabemos qué pasó**, porque el registro anterior no guardaba
 * el desenlace. `descartada` diría que decidimos no ir, y fuimos. `perdida`
 * afirmaría una derrota que nadie registró.
 *
 * Un hueco se ve; un dato inventado se cita. Así que la sección dice la verdad
 * —vienen del registro anterior y no tienen desenlace— y no escribe ninguno.
 *
 * ── POR QUÉ `migrado` Y NO LA FECHA DE CIERRE ───────────────────────────────
 *
 * Filtrar por "cierre ya pasó" habría sacado de Activas el trabajo REAL de
 * Karen: una licitación que presentó y cuyo plazo venció es exactamente donde
 * está esperando el resultado para registrarlo. Esconderla sería peor que el
 * problema que se arregla.
 *
 * `migrado` no es un atajo: es el campo que marca "vino de un registro que no
 * guardaba desenlaces", que es la propiedad que importa. La fecha de cierre
 * es la EVIDENCIA de que ninguna está en vuelo, no el criterio.
 */

/**
 * Hasta dónde llega la cola, en días.
 *
 * ── POR QUÉ DERIVADO Y NO ESCRITO ───────────────────────────────────────────
 *
 * El conjunto de datos abiertos de SECOP va con retraso: medido el 14-nov-2026,
 * tenía CERO filas publicadas el 13 y 30 del 12 contra las 108-144 de un día
 * hábil normal. El radar no puede ver lo que la fuente no publicó, y no hay
 * fuente más oportuna (ver `docs/latencia-fuente.md`).
 *
 * Eso no se arregla; se DECLARA. Pero se declara con el dato, no con una
 * constante: si mañana el retraso baja a un día, el texto lo dice solo, y si
 * sube, también. Una frase escrita a mano envejece sin que nadie se entere —
 * y un panel que afirma algo falso sobre su propia cobertura es peor que uno
 * que no dice nada.
 */
export function hastaDondeLlegaLaCola(
  ls: readonly Pick<LicitacionConId, 'cronograma' | 'radar'>[],
  hoy: string,
): { fecha: string | null; dias: number | null } {
  let max: string | null = null
  for (const l of ls) {
    // Solo las del radar: una histórica cargada a mano no dice nada sobre la
    // frescura de la fuente.
    if (!esDelRadar(l)) continue
    const p = l.cronograma?.publicacion
    const iso = p == null ? null : isoLocal(p.toDate())
    if (iso !== null && (max === null || iso > max)) max = iso
  }
  if (max === null) return { fecha: null, dias: null }
  const ms = Date.parse(hoy + 'T00:00:00Z') - Date.parse(max + 'T00:00:00Z')
  return { fecha: max, dias: Math.max(0, Math.round(ms / 86400000)) }
}

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

/** `'2026-11-12'` → `'12 de noviembre'`. */
export function fechaEnPalabras(iso: string): string {
  const [, m, d] = iso.split('-')
  const mes = MESES[Number(m) - 1]
  return mes === undefined ? iso : `${Number(d)} de ${mes}`
}

/**
 * HASTA CUÁNDO LLEGAN LOS DATOS ABIERTOS, y si eso ya es un atraso.
 *
 * Dos cosas distintas en una frase:
 *  · **Siempre, en gris:** hasta qué día llegan. Es un hecho de la fuente, no
 *    una alarma, y verlo todos los días es lo que hace que alguien note el día
 *    que deja de avanzar.
 *  · **Pasados los días de `DIAS_ATRASO_FUENTE`, en ámbar:** que está atrasado
 *    y qué hacer —el botón del buscador, que lee el portal público y no espera
 *    a que la fuente se ponga al día.
 *
 * Es DERIVADO de la publicación más reciente que hay en la cola: si el retraso
 * de SECOP baja, el texto lo dice solo. Una frase escrita a mano envejece sin
 * que nadie se entere. `null` solo cuando no hay con qué medir.
 *
 * El umbral son 7 días (decisión de Giovanny, 27-dic-2026). Medido el mismo
 * día: la fuente llega 4 a 5 días tarde en su funcionamiento normal, así que 7
 * deja pasar lo habitual y habla cuando de verdad se quedó quieta.
 */
export const DIAS_ATRASO_FUENTE = 7

export interface AvisoDatoAbierto {
  /** Lo que se muestra siempre. */
  readonly texto: string
  /** Lo que se agrega cuando la fuente se quedó atrás, o `null`. */
  readonly atraso: string | null
  readonly dias: number
}

export function avisoDeCobertura(
  ls: readonly Pick<LicitacionConId, 'cronograma' | 'radar'>[],
  hoy: string,
): AvisoDatoAbierto | null {
  const { fecha, dias } = hastaDondeLlegaLaCola(ls, hoy)
  if (fecha === null || dias === null) return null
  return {
    texto: `Datos abiertos al ${fechaEnPalabras(fecha)}`,
    atraso: dias > DIAS_ATRASO_FUENTE
      ? 'Los datos abiertos están atrasados: usa Buscar procesos nuevos'
      : null,
    dias,
  }
}

/**
 * LA CITA DE FUENTE. Literal, siempre visible en la pantalla del radar.
 *
 * ── POR QUÉ ESTÁ ACÁ Y POR QUÉ ES LITERAL ───────────────────────────────────
 * Es una OBLIGACIÓN, no una cortesía: la directriz 2 del concepto jurídico
 * sobre el acceso al SECOP la exige «inmediatamente», y era —medido— el único
 * incumplimiento verificado que teníamos. Lo único que autoriza al radar a
 * existir es la política de datos abiertos, y citarla es la contrapartida.
 *
 * El texto no se parafrasea: va EXACTO, porque lo que se cita es el nombre del
 * portal que nos autoriza, no una descripción nuestra de él. Hay un test que
 * lo fija para que nadie lo «mejore» al pasar.
 *
 * ── LO QUE TODAVÍA NO DICE, y es deliberado ─────────────────────────────────
 * La directriz pide además la fecha de última actualización del dato «cuando
 * venga en el original». El original SÍ la trae —`fecha_de_ultima_publicaci`,
 * presente en el 82,6 % de las filas vivas del universo del radar, medido el
 * 2-dic-2026— pero hoy NO se persiste: está justificada como no-mapeada. Traerla
 * exige una decisión de tipo (ISO verbatim contra `Timestamp`) que merece su
 * propia revisión, así que la cita entra sola y la fecha queda scopeada. Decir
 * la fuente sin la fecha es incompleto; no decir ninguna de las dos era el
 * incumplimiento.
 */
export const CITA_FUENTE_RADAR = 'Fuente: PORTAL DE DATOS ABIERTOS - SECOPII'

/**
 * ¿Esta licitación compite por un cupo de la semana?
 *
 * Solo verdes y amarillas. Una roja no ocupa capacidad porque el portero no
 * la deja avanzar sin override — y si tiene override, el criterio ya no la
 * está frenando y entra a competir como cualquiera.
 */
export function compitePorCupo(l: Pick<Licitacion, 'semaforo' | 'override_manual'>): boolean {
  return l.semaforo !== 'rojo' || l.override_manual !== null
}

/**
 * Orden de las activas: por fecha de cierre ASCENDENTE — lo que vence primero
 * primero. Sin fecha va al final (no se puede priorizar lo que no tiene reloj),
 * y entre iguales manda el número de proceso para que el orden sea estable
 * entre renders.
 */
export function ordenarPorCierre(a: LicitacionConId, b: LicitacionConId): number {
  const ma = a.cronograma.cierre?.toMillis?.() ?? null
  const mb = b.cronograma.cierre?.toMillis?.() ?? null
  if (ma === null && mb === null) return a.numero_proceso.localeCompare(b.numero_proceso, 'es')
  if (ma === null) return 1
  if (mb === null) return -1
  if (ma !== mb) return ma - mb
  return a.numero_proceso.localeCompare(b.numero_proceso, 'es')
}

// ── La fecha que GOBIERNA la fila (27-dic-2026) ─────────────────────────────

/** Estados en los que todavía hay que manifestar interés para poder ofertar. */
const ANTES_DE_MANIFESTAR: readonly EstadoLicitacion[] = [
  'detectada', 'en_evaluacion', 'en_preparacion',
]

export interface FechaQueGobierna {
  /**
   * Día local (`YYYY-MM-DD`) de la fecha que manda, para comparar contra
   * `hoy` — misma granularidad que `cierreIsoDe` y `fechaDeVencimiento`, de la
   * que depende que «el día del límite todavía cuenta».
   */
  fecha: string | null
  /**
   * El instante, para ORDENAR. Va aparte del día a propósito: `ordenarPorCierre`
   * ordenaba por milisegundos, y ordenar por día dejaría a dos procesos que
   * cierran el mismo día en un orden arbitrario — una pérdida de precisión
   * silenciosa justo en la lista que se trabaja de arriba hacia abajo.
   */
  millis: number | null
  por: 'manifestacion' | 'cierre'
}

/**
 * Cuál de las dos fechas manda en esta fila.
 *
 * En MENOR CUANTÍA, mientras no se haya manifestado, manda la manifestación y
 * no el cierre. No es una preferencia de presentación: es la fecha real del
 * proceso. Sin manifestar a tiempo no hay a qué presentarse, así que ordenar y
 * medir urgencia por el cierre muestra días que no existen — el caso de San
 * Mateo, cuya manifestación venció el 23 de diciembre con el cierre el 30: por
 * el cierre parecía una semana de trabajo por delante, y no quedaba nada.
 *
 * Ya manifestada (o cualquier otra modalidad), manda el cierre: la
 * manifestación ya se cumplió y lo que queda por delante es armar la oferta.
 *
 * ── LO QUE ESTO **NO** CAMBIA, Y POR QUÉ ────────────────────────────────────
 * El cálculo de «¿alcanza a armar la oferta?» (`evaluarVentana`,
 * `porQueNoAlcanza`, `avisoAlFilo`) SIGUE midiendo contra el cierre, a
 * propósito. Ese cálculo cuenta días hábiles para PREPARAR UNA PROPUESTA;
 * manifestar interés no toma días, toma minutos. Meterle la manifestación
 * diría «no alcanza a armarla» cuando la verdad es «manifiesta hoy y tienes
 * hasta el cierre para armarla» — un consejo equivocado en la dirección cara:
 * descartar un proceso que sí se podía trabajar.
 *
 * La urgencia de la manifestación se atiende donde corresponde: esta fecha
 * ordena la fila y la encabeza, y los avisos a 3 y 1 día hábil del plazo
 * (`obligacionCierre.ts`) son los que avisan a tiempo.
 */
export function fechaQueGobierna(
  l: Pick<Licitacion, 'cronograma' | 'modalidad' | 'estado'>
    & Partial<Pick<Licitacion, 'radar' | 'fase_actual' | 'estado_fuente'>>,
): FechaQueGobierna {
  const cierre = {
    fecha: cierreIsoDe(l as DatosSinOfertas),
    millis: l.cronograma.cierre?.toMillis?.() ?? null,
    por: 'cierre' as const,
  }
  if (l.modalidad !== 'menor_cuantia') return cierre
  if (!ANTES_DE_MANIFESTAR.includes(l.estado)) return cierre
  const manif = l.cronograma.manifestacion?.toDate?.()
  if (!manif) return cierre
  // Vencida, manda igual: es lo que explica por qué la fila no es trabajable.
  // Lo contrario —caer al cierre cuando la manifestación ya pasó— es
  // exactamente el error que este bloque vino a quitar.
  return {
    fecha: isoLocal(manif),
    millis: l.cronograma.manifestacion?.toMillis?.() ?? manif.getTime(),
    por: 'manifestacion',
  }
}

/**
 * Orden por la fecha que gobierna. Mismo criterio que `ordenarPorCierre` —lo
 * que cierra primero va primero, sin fecha al final, desempate estable por
 * número de proceso— pero mirando la fecha correcta de cada fila.
 */
export function ordenarPorFechaQueGobierna(
  a: LicitacionConId, b: LicitacionConId,
): number {
  const ma = fechaQueGobierna(a).millis
  const mb = fechaQueGobierna(b).millis
  if (ma === null && mb === null) return a.numero_proceso.localeCompare(b.numero_proceso, 'es')
  if (ma === null) return 1
  if (mb === null) return -1
  if (ma !== mb) return ma - mb
  return a.numero_proceso.localeCompare(b.numero_proceso, 'es')
}

// ── Lo que dice la FUENTE sobre el proceso (4-dic-2026) ─────────────────────

/**
 * Lectura de `estado_fuente` para la pantalla: qué dice la entidad del
 * proceso, y qué se puede hacer con eso sin pisarle la decisión a nadie.
 */
export interface LecturaDeLaFuente {
  /** Lo que la fuente reporta, o `null` si no hay dato utilizable. */
  fuente: EstadoFuenteSecop | null
  /** La fuente dice que el proceso está detenido (cancelado o suspendido). */
  detenido: boolean
  /** Alguien de NEG ya decidió algo sobre este proceso. */
  decidido_por_persona: boolean
  /**
   * Estado al que el panel PROPONE mover el proceso, o `null` si no propone
   * nada. Nunca se aplica solo: es una propuesta para que una persona la
   * acepte, y el descarte exige además un motivo que el sistema no elige.
   */
  destino_propuesto: EstadoLicitacion | null
  /** La frase que va en la fila. Vacía si no hay nada que decir. */
  frase: string
}

/** Las etiquetas de pantalla, en un solo sitio. */
export const FRASE_FUENTE: Record<EstadoFuenteSecop, string> = {
  cancelado: 'la entidad canceló el proceso',
  suspendido: 'la entidad suspendió el proceso',
  seleccionado: '',
  publicado: '',
  evaluacion: '',
  borrador: '',
  abierto: '',
  aprobado: '',
  en_aprobacion: '',
}

/**
 * ¿Qué dice la fuente, y qué se hace con eso?
 *
 * ── LA REGLA QUE NO SE NEGOCIA ──────────────────────────────────────────────
 * **Nunca se sobrescribe una decisión humana.** El único estado que escribe el
 * radar es `detectada`, el del nacimiento: cualquier otro lo puso una persona.
 * Así que la línea es exactamente esa, y es verificable sin adivinar
 * intenciones — `estado !== 'detectada'` significa que alguien ya decidió.
 *
 *  · `detectada` + la fuente dice cancelado → se PROPONE `descartada`, que es
 *    una transición legal desde `detectada` y no exige consecutivo. La
 *    propuesta no se aplica sola: `descartada` necesita un `motivo_descarte`
 *    del vocabulario cerrado, y elegirlo es de la persona. El panel abre el
 *    modal; no escribe.
 *  · cualquier otro estado → `destino_propuesto: null`. SOLO SE ANOTA. Si NEG
 *    ya presentó la oferta, que la entidad cancele es un hecho que hay que
 *    ver, no una razón para borrar que se presentó.
 *
 * ── POR QUÉ NO EXISTE UN ESTADO `cancelada` ─────────────────────────────────
 * Porque crearlo no es una decisión de implementación: cambia la máquina de
 * estados, el vocabulario de descarte con el que se cuenta el año, y las
 * reglas. Quedó como pregunta para Giovanny, y mientras no se responda el
 * panel refleja el hecho sin inventar un estado para guardarlo.
 */
export function lecturaDeLaFuente(
  l: Pick<Licitacion, 'estado' | 'estado_fuente'>,
): LecturaDeLaFuente {
  const fuente = l.estado_fuente ?? null
  const detenido = fuente !== null && ESTADOS_FUENTE_DETENIDOS.includes(fuente)
  const decidido_por_persona = l.estado !== 'detectada'
  if (!detenido) {
    return {
      fuente, detenido: false, decidido_por_persona,
      destino_propuesto: null, frase: '',
    }
  }
  const que_dice = FRASE_FUENTE[fuente as EstadoFuenteSecop]
  return {
    fuente,
    detenido: true,
    decidido_por_persona,
    destino_propuesto: decidido_por_persona ? null : 'descartada',
    frase: decidido_por_persona
      // Ni «incumplimiento» ni «error»: es un hecho de la fuente puesto al
      // lado de una decisión de NEG que sigue en pie.
      ? `${que_dice} — tu decisión se queda como está`
      : `${que_dice} — conviene descartarlo con motivo`,
  }
}

/**
 * ¿Esta fila llega de fuera de la zona principal? (todo lo que no es Bogotá
 * ni Cundinamarca dentro de la frontera del radar: hoy Boyacá y Antioquia).
 *
 * Un departamento vacío NO se trata como fuera de zona: eso sería acusar al
 * proceso de algo que el dato no dice. Se queda con los de adentro y la fila
 * no lleva etiqueta.
 */
export function fueraDeZonaPrincipal(l: Pick<Licitacion, 'entidad'>): boolean {
  const d = l.entidad.departamento
  if (!d || d.trim() === '') return false
  return !esZonaPrincipal(d)
}

/** La etiqueta que llevan esas filas, una sola vez en todo el sistema. */
export { ETIQUETA_FUERA_DE_ZONA }

/**
 * Orden de la COLA DEL RADAR: la zona principal primero y, dentro de cada
 * grupo, lo que vence primero primero.
 *
 * ── POR QUÉ ACÁ Y NO EN LA CAPACIDAD (4-dic-2026) ────────────────────────
 * Esta cola es de TRIAGE: en qué orden mirar lo que acaba de llegar. Ahí sí
 * tiene sentido que Bogotá y Cundinamarca vayan primero — es donde NEG es la
 * MiPyme local y donde está el grueso de su historia.
 *
 * `repartirPorCapacidad` NO usa este orden, y es deliberado: esa es la cola
 * de TRABAJO de la semana y se ordena por fecha de cierre. Poner el
 * territorio por encima del plazo empujaría fuera del cupo un proceso de
 * Tunja que cierra mañana para dejar entrar uno de Bogotá que cierra en tres
 * semanas. Un plazo no se negocia con la geografía.
 */
export function ordenarZonaPrincipalPrimero(a: LicitacionConId, b: LicitacionConId): number {
  const fa = fueraDeZonaPrincipal(a) ? 1 : 0
  const fb = fueraDeZonaPrincipal(b) ? 1 : 0
  if (fa !== fb) return fa - fb
  return ordenarPorFechaQueGobierna(a, b)
}

/**
 * ¿El origen no le dio ninguna fecha a este proceso?
 *
 * Desde el PR #252 la corrida automática excluye estas filas, así que una que
 * esté en la colección entró por el BARRIDO AUTORIZADO del backlog.
 */
export function sinFechaEnElOrigen(l: Pick<Licitacion, 'radar'>): boolean {
  return l.radar?.origen_fecha === 'ninguna'
}

/** Días hábiles sin fecha de cierre antes de preguntar si sigue abierto. */
export const DIAS_SIN_FECHA = 10

/** Lo que SECOP muestra cuando la entidad ya cerró la recepción. */
const FUENTE_YA_CERRO: Partial<Record<EstadoFuenteSecop, string>> = {
  evaluacion: 'SECOP ya lo muestra en evaluación',
  seleccionado: 'SECOP ya lo muestra adjudicado',
}

/**
 * ¿Hay que preguntar si este proceso sin fecha sigue abierto? Devuelve por qué,
 * o `null`. No esconde nada: lo mueve a una lista donde una persona decide.
 *
 * Quien tiene fecha que lo gobierne (cierre o manifestación) no entra. Después
 * de «dejar 10 días más» solo manda ese plazo: si no, lo que SECOP muestra en
 * evaluación volvería a la lista el mismo día.
 */
export function motivoSigueAbierto(
  l: Parameters<typeof fechaQueGobierna>[0]
    & Partial<Pick<Licitacion, 'creado_en' | 'sin_fecha_revisado'>>,
  hoy: string,
): string | null {
  if (fechaQueGobierna(l).fecha !== null) return null
  const revisado = l.sin_fecha_revisado?.el?.toDate?.()
  const yaCerro = l.estado_fuente ? FUENTE_YA_CERRO[l.estado_fuente] : undefined
  if (!revisado && yaCerro) return yaCerro
  const desde = revisado ?? l.creado_en?.toDate?.()
  if (!desde) return null
  const dias = diasHabilesEntre(isoLocal(desde), hoy)
  if (dias === null || dias < DIAS_SIN_FECHA) return null
  return `Lleva ${dias} días hábiles sin fecha de cierre`
}

/** La fase en la que un proceso YA pasó la puerta de la manifestación. */
export const FASE_PRESENTACION_OFERTA = 'Presentación de oferta'
/** La fase de la puerta misma. Si está en `fases_previas`, la puerta existió. */
export const FASE_MANIFESTACION = 'Manifestación de interés (Menor Cuantía)'

/**
 * ¿HUBO puerta de manifestación en este proceso? Corriente o ya pasada.
 *
 * ── POR QUÉ ESTO ES UNA FUNCIÓN Y NO TRES COPIAS (22, 10-dic-2026) ─────────
 * La condición estaba escrita a mano en tres lugares —la compuerta de la fecha
 * (`faltaFechaManifestacion`), el chip (`clasificarManifestacion`) y el modal
 * de admisión— y en un CUARTO, el adaptador del semáforo que decide la bandera
 * que se GUARDA en el documento, estaba escrita a medias: solo
 * `fase === FASE_MANIFESTACION`, sin mirar `fases_previas`.
 *
 * Consecuencia medida: un proceso que ya había pasado a presentación de oferta
 * mostraba el chip amarillo en pantalla y guardaba la bandera en `false`. **El
 * panel lo marcaba y el documento no.** Con una sola implementación compartida
 * eso no puede volver a divergir — no por disciplina, por construcción.
 *
 * El contrato declarado del motivo `MANIFESTACION_SIN_CONFIRMAR` en
 * `semaforo.ts` siempre dijo «**hubo** fase de manifestación de interés y
 * nadie anotó su fecha límite». Esta función es ese «hubo».
 *
 * Toma primitivos y no un `Licitacion` a propósito: el adaptador del radar la
 * llama con los campos crudos del dataset, antes de que exista el documento.
 */
export function huboFaseManifestacion(
  fase: string | null | undefined,
  fases_previas: readonly string[] | null | undefined,
): boolean {
  return fase === FASE_MANIFESTACION
    || (fases_previas ?? []).some(f => f === FASE_MANIFESTACION)
}

export type MotivoNoAlcanza =
  | 'plazo_vencido'
  | 'ventana_insuficiente'

export interface NoAlcanza {
  motivo: MotivoNoAlcanza
  /** Lo que la fila dice, en una línea. */
  frase: string
}

/** Fecha de cierre como `AAAA-MM-DD` local, o `null`. */
export function cierreIsoDe(l: Pick<Licitacion, 'cronograma'>): string | null {
  const d = l.cronograma.cierre?.toDate?.()
  return d ? isoLocal(d) : null
}

/**
 * ¿La manifestación de interés ya cerró para este proceso?
 *
 * ── LO QUE NO SE PUEDE MIRAR ───────────────────────────────────────
 * El límite de manifestación NO existe en datos abiertos: medido sobre 10.421
 * procesos de 2026, `fecha_de_recepcion_de` vale lo mismo en la fila de
 * manifestación y en la de oferta en el 85,8 % — es el límite de la OFERTA,
 * estampado también sobre la otra. No hay fecha que comparar.
 *
 * ── LO QUE SÍ, Y HASTA DÓNDE ───────────────────────────────────
 * La FASE. Que un proceso esté en «Presentación de oferta» y que su referencia
 * registre haber pasado por manifestación es un HECHO del origen: es el origen
 * diciendo por dónde pasó.
 *
 * Lo que NO es un hecho del origen es el paso siguiente — «entonces la puerta
 * se cerró» —, que es una inferencia del flujo normativo de la menor cuantía
 * (manifestación → sorteo → oferta). La inferencia es razonable y no está en
 * la tabla, así que **lo que la fila le dice a Karen afirma solo el hecho** y
 * la invita a confirmar en el portal (ver `porQueNoAlcanza`).
 *
 * La asimetría es la misma del léxico negativo: si decimos «cerró» y no cerró,
 * Karen descarta y el error es invisible; si decimos «pasó a fase de oferta»,
 * abre, mira y el costo es un clic. Medido el 14-nov-2026: el portal publica
 * el `Plazo para manifestación de Interés` con hora exacta —21 fechas en su
 * cronograma— así que ese clic tiene dónde terminar.
 *
 * Las dos condiciones son necesarias. `menor_cuantia` sola no alcanza —la
 * modalidad «Sin Manifestacion Interes» también mapea ahí, 4.817 procesos— y
 * «está en fase de oferta» sola tampoco: una mínima cuantía está siempre en
 * esa fase y nunca tuvo manifestación.
 *
 * ── LO QUE ESTA INFERENCIA NO PUEDE HACER NUNCA ─────────────────
 * **Regla de negocio de Giovanny, 7-dic-2026:** la creación del proceso
 * nunca se suprime por inferencia de manifestación; solo el cierre de
 * ofertas vencido al nacer suprime el T0. Ante duda, se crea, se marca
 * `MANIFESTACION_SIN_CONFIRMAR` y se audita.
 *
 * O sea: esto elige EN QUÉ GRUPO se muestra un documento que ya existe, y no
 * tiene voz sobre si el documento nace. Un proceso donde la manifestación
 * todavía podría ser viable no sale de la bandeja en silencio. Está en
 * `docs/recall-radar.md`, sección 1-bis, y fijado en las pruebas del bloque
 * «la inferencia de manifestación NUNCA saca un proceso de la vista».
 */
export function manifestacionCerrada(l: Pick<Licitacion, 'radar'>): boolean {
  const r = l.radar
  if (!r) return false
  return r.fase === FASE_PRESENTACION_OFERTA
    && (r.fases_previas ?? []).some(f => f === FASE_MANIFESTACION)
}

/**
 * ¿Por qué este proceso ya no se puede trabajar? `null` si sí se puede.
 *
 * DOS razones, y el orden importa porque la fila muestra UNA:
 *  1. el plazo pasó — el hecho más duro, no hay nada que agregar;
 *  2. no da el tiempo — lo mide `evaluarVentana`, que existe desde el 1.4 y ya
 *     cuenta días hábiles contra horas de armado por modalidad. No se inventa
 *     ningún umbral nuevo acá.
 *
 * ── POR QUÉ YA NO HAY UNA TERCERA (15, 8-dic-2026) ─────────────────────────
 * Hubo un motivo `manifestacion_cerrada` que sacaba de la cola a todo proceso
 * con la manifestación INFERIDA como cerrada. Lo quitó la decisión de Giovanny
 * del 7-dic-2026: una inferencia no deja un proceso sin trabajar. Ahora ese
 * caso sigue en la bandeja, marcado `MANIFESTACION_SIN_CONFIRMAR`, y lo que
 * decide si se puede trabajar es el TIEMPO, no la conjetura sobre la puerta.
 * El dato duro —cierre vencido— sigue mandando por la razón 1.
 */
export function porQueNoAlcanza(
  l: DatosSinOfertas & Pick<Licitacion, 'modalidad'>,
  hoy: string, horasUtilesDia: number,
): NoAlcanza | null {
  if (sinOfertasAun(l, hoy) !== null) return null
  const v = evaluarVentana(cierreIsoDe(l), l.modalidad, hoy, horasUtilesDia)

  if (v.vencida) return { motivo: 'plazo_vencido', frase: 'El plazo ya pasó' }
  if (v.insuficiente) {
    const d = v.dias_habiles ?? 0
    const faltan = `hacen falta ${v.necesarios}`
    return {
      motivo: 'ventana_insuficiente',
      frase: d === 0
        ? `Plazo apretado: cierra hoy y ${faltan}`
        : `Plazo apretado: ${d === 1 ? 'queda 1 día hábil' : `quedan ${d} días hábiles`}, ${faltan}`,
    }
  }
  return null
}

/**
 * AL FILO: cabe, pero exactamente. El sistema informa, no decide — mismo
 * criterio que el rojo informado: la fila se queda arriba, trabajable, y dice
 * en qué se está metiendo quien la tome.
 *
 * Medido sobre la cola real: cuatro mínimas cuantías que cerraban al día
 * siguiente tenían 1 día hábil y necesitaban 1. El modelo dice que cabe, y es
 * cierto; lo que no dice solo es que no hay ni un día de margen.
 *
 * ⚠ `horas_utiles_dia` es HOY UN SUPUESTO, no un dato medido — ver la nota en
 * `docs/onboarding-licitaciones.md`. Este aviso hereda esa incertidumbre, y es
 * justamente la razón de informar en vez de decidir.
 */
export function avisoAlFilo(
  l: DatosSinOfertas & Pick<Licitacion, 'modalidad'>, hoy: string, horasUtilesDia: number,
): string | null {
  if (sinOfertasAun(l, hoy) !== null) return null
  const v = evaluarVentana(cierreIsoDe(l), l.modalidad, hoy, horasUtilesDia)
  if (v.vencida || v.insuficiente || v.dias_habiles === null) return null
  if (v.dias_habiles > v.necesarios) return null
  return v.dias_habiles === 1
    ? 'Justo al filo: queda 1 día hábil y hace falta 1 — habría que armarla hoy'
    : `Justo al filo: quedan ${v.dias_habiles} días hábiles y hacen falta ${v.necesarios}`
}

/**
 * ¿Este proceso tuvo manifestación de interés y nadie anotó su fecha límite?
 *
 * No es un reproche. Desde el 27-dic-2026 el radar la trae del dato abierto, y
 * cuando llega acá es porque la fuente no la tenía: ahí la única forma de
 * tenerla sigue siendo que alguien la lea del pliego. Sin ella, el aviso de la
 * «ventana fatal» no se puede dar, y el cierre —que sí se ve— muestra más
 * tiempo del que realmente hay.
 */
export function faltaFechaManifestacion(
  l: Pick<Licitacion, 'cronograma' | 'radar'>,
): boolean {
  const r = l.radar
  if (!r) return false
  return huboFaseManifestacion(r.fase, r.fases_previas)
    && l.cronograma.manifestacion == null
}

// ── v1.2 · LA MANIFESTACIÓN DE INTERÉS: CUATRO SITUACIONES ────────────────
//
// Todo este bloque se DERIVA, no se acumula. Es el mismo argumento que ya
// hace `vencioEsperando` más abajo: `creado_en`, `cronograma` y `radar` están
// en el documento, así que estas cifras se calculan hacia atrás en cualquier
// momento y no hace falta ningún contador que alguien tenga que acordarse de
// incrementar — y un contador incrementado no se puede auditar contra nada.
//
// ── POR QUÉ `radar` ALCANZA PARA SABER CÓMO ESTABA AL DETECTARLO ─────────
// `radar` está en `CAMPOS_PROTEGIDOS` (`radarCorrida.ts`): se escribe una vez
// al nacer el documento y ninguna corrida lo refresca nunca, porque es
// procedencia del nacimiento, o sea historia. Así que `radar.fase` y
// `radar.fases_previas` son una FOTO DEL MOMENTO DE LA DETECCIÓN, y leerlas
// hoy responde «cómo estaba cuando lo encontramos» sin guardar ninguna
// instantánea nueva. La fecha de detección es `creado_en`, que ya está ahí.

/**
 * ¿La manifestación estaba ABIERTA cuando el radar lo encontró?
 *
 * La fase corriente del proceso en ese momento ERA la manifestación. Es la
 * condición que separa «no se pudo» de «posiblemente se podía y no se hizo»,
 * y la única que puede poner un proceso en la cola de gerencia.
 */
export function manifestacionAbiertaAlDetectar(l: Pick<Licitacion, 'radar'>): boolean {
  return l.radar?.fase === FASE_MANIFESTACION
}

/**
 * ¿Una persona ya decidió sobre este proceso?
 *
 * `detectada` es el único estado que escribe el radar, así que cualquier otro
 * lo puso alguien. Se consulta ANTES que todo lo demás en
 * `clasificarManifestacion`, por la regla que no se negocia: nunca se
 * sobrescribe ni se cuestiona una decisión humana.
 */
function decidioUnaPersona(l: Pick<Licitacion, 'estado'>): boolean {
  return l.estado !== 'detectada'
}

export type SituacionManifestacion =
  /** No hay nada pendiente acá: no hubo fase, o ya se registró, o alguien decidió. */
  | 'no_aplica'
  /**
   * Falta la fecha límite de manifestación. Amarillo + el panel la exige.
   *
   * Desde la decisión del 7-dic-2026 acá cae TAMBIÉN el caso inferido —la fase
   * sugiere que la puerta cerró, pero ningún dato lo dice—, que antes tenía su
   * propia sección «llegaron tarde». Es el grupo de «fecha no confirmada».
   */
  | 'sin_confirmar'
  /** Estaba abierta, el plazo pasó, y no hay fecha registrada ni descarte. */
  | 'revision_gerencia'

/**
 * LAS CUATRO SITUACIONES, en el orden en que se evalúan — y el orden ES el
 * criterio, no una casualidad de implementación:
 *
 *  1. **¿decidió una persona?** → `no_aplica`. Primero que todo. Si alguien
 *     ya presentó, manifestó o descartó con motivo, el sistema no tiene nada
 *     que exigirle ni que reclamarle.
 *  2. **¿hubo fase de manifestación?** → si no, `no_aplica`: sale
 *     `MENOR_CUANTIA` y puede quedar verde. Una mínima cuantía nunca tuvo
 *     puerta.
 *  3. **¿está registrada la fecha?** → `no_aplica`: bandeja normal, y el
 *     punto 6 se encarga de avisar a 3 y 1 días hábiles.
 *  4. **¿ya pasó el cierre?** → `revision_gerencia`.
 *  5. si no, `sin_confirmar`.
 *
 * ── LA REGLA DE GIOVANNY (7-dic-2026), Y EL PASO QUE LE SOBRABA ────────────
 * **«Solo llegan al panel los vigentes y los de fecha no confirmada; el muerto
 * confirmado por cierre vencido no llega. El inferido no es muerto: se marca y
 * se audita.»**
 *
 * Esto REVISA la asimetría del #312. Antes había un paso 3 que devolvía
 * `llego_tarde` cuando la manifestación se INFERÍA cerrada, y esa fila iba a
 * una sección propia rotulada «No había nada que hacer». La frase era falsa:
 * cuando solo estamos infiriendo, la manifestación podría seguir abierta.
 *
 * Ese paso ya no existe. El caso inferido baja por la escalera como cualquier
 * otro y termina en `sin_confirmar` —marcado, visible y trabajable—, o en
 * `no_aplica` si alguien ya registró la fecha.
 *
 * LAS DOS MITADES, que no son simétricas a propósito:
 *  · **dato duro** (cierre de ofertas ya vencido al nacer) → el documento NO
 *    SE CREA. Vive en la exclusión «nació vencida» del #316, fuera de acá.
 *  · **inferencia** (la fase sugiere que la puerta cerró, sin dato duro) → se
 *    crea, se marca y se audita. Es este archivo.
 *
 * Lo único que sigue mandando a `revision_gerencia` es el paso 4, y ahí la
 * prueba es un dato duro —el cierre pasó— no una conjetura.
 *
 * ── EL HUECO, DECLARADO ────────────────────────────────────────────
 * Sin fecha registrada NO se puede saber cuándo venció la manifestación: ese
 * límite no está en datos abiertos y `radar.fase` quedó congelada al nacer.
 * Así que el paso 5 usa el CIERRE como prueba suficiente —la manifestación
 * precede siempre al cierre, así que si el cierre pasó, la puerta también—, y
 * la consecuencia es deliberada: un proceso que nadie registró y nadie
 * descartó, y cuyo cierre pasó, cae en la cola de gerencia. **Porque esa
 * omisión sí es nuestra.** Lo que el diseño NO hace es adivinar la fecha para
 * poder clasificarlo.
 */
export function clasificarManifestacion(
  l: Pick<Licitacion, 'estado' | 'radar' | 'cronograma'>, hoy: string,
): SituacionManifestacion {
  if (decidioUnaPersona(l)) return 'no_aplica'
  const r = l.radar
  if (!r) return 'no_aplica'
  if (!huboFaseManifestacion(r.fase, r.fases_previas)) return 'no_aplica'
  // 15 (8-dic-2026): acá estaba `if (llegoTarde(l)) return 'llego_tarde'`. Lo
  // quitó la decisión de Giovanny: la inferencia no saca un proceso de la
  // bandeja ni lo rotula «no había nada que hacer». Cae en `sin_confirmar`.
  if (l.cronograma.manifestacion != null) return 'no_aplica'
  const cierre = cierreIsoDe(l)
  if (cierre !== null && cierre < hoy) return 'revision_gerencia'
  return 'sin_confirmar'
}

/**
 * ¿Sigue ABIERTA en la cola de gerencia? Dos condiciones, y la segunda es la
 * que hace que la cola signifique algo: gerencia todavía no la marcó revisada.
 *
 * Una vez marcada, el proceso deja la cola y la traza se queda en el
 * documento. La cola mide lo que falta mirar, no lo que pasó.
 */
export function enRevisionDeGerencia(
  l: Pick<Licitacion, 'estado' | 'radar' | 'cronograma' | 'revision_gerencia'>,
  hoy: string,
): boolean {
  if (clasificarManifestacion(l, hoy) !== 'revision_gerencia') return false
  return l.revision_gerencia?.revisada_por == null
}

/**
 * LOS TEXTOS DE PANTALLA de todo este bloque, en un solo lugar.
 *
 * Están juntos para que se puedan LEER JUNTOS y para que un test los recorra
 * entero: ninguno nombra a una persona, ninguno dice «incumplimiento», y
 * ninguno atribuye una omisión a nadie. Eso no es cosmética. El módulo no
 * está en servicio, los avisos del punto 6 acaban de construirse, y la fecha
 * que falta no está en datos abiertos: escribir «incumplimiento» en la
 * pantalla de alguien sería una afirmación falsa.
 *
 * La redacción tiene dos decisiones que conviene no deshacer sin pensarlas:
 *  · «llegaron tarde» dice explícitamente que NO HABÍA NADA QUE HACER, para
 *    que la sección no se lea como un reproche;
 *  · la cola de gerencia habla del PROCESO, no de la persona: «venció sin
 *    registro», nunca «nadie lo registró».
 */
/**
 * LA COMPUERTA DE LA FECHA DE MANIFESTACIÓN (v1.2).
 *
 * Es una compuerta APARTE del portero del semáforo (invariante 3), no una
 * ampliación suya: el portero mira el semáforo y nada más, y meterle una
 * segunda condición mezclaría dos invariantes en una función. Acá viven las
 * dos juntas solo en el momento de usarlas.
 *
 * ── QUÉ BLOQUEA, Y QUÉ NO ───────────────────────────────────────────
 * Bloquea los TRES ESTADOS DE COMPROMISO (`ESTADOS_TRAS_PORTERO`:
 * `en_preparacion`, `manifestada`, `presentada`) cuando falta la fecha límite
 * de manifestación. NO bloquea `en_evaluacion` y NO bloquea `descartada`:
 *
 *  · mirar y evaluar no cuesta nada y no debe costar un formulario. La
 *    compuerta existe para que nadie se comprometa con un proceso cuyo plazo
 *    real no se conoce, no para que nadie pueda leerlo.
 *  · descartar con motivo es una de las DOS SALIDAS que la obligación ofrece.
 *    Bloquearla dejaría al proceso sin ninguna salida, que es la definición
 *    de una trampa.
 */
export function compuertaManifestacion(
  l: Pick<Licitacion, 'estado' | 'radar' | 'cronograma' | 'modalidad'>,
  destino: EstadoLicitacion,
): { permite: boolean; razon: string } {
  const libre = { permite: true, razon: '' }
  if (!ESTADOS_TRAS_PORTERO.includes(destino)) return libre
  if (l.cronograma.manifestacion != null) return libre
  // Quien ya manifestó pasó la puerta: pedirle el plazo sería encerrarlo.
  if (l.estado === 'manifestada') return libre
  // NO se usa `clasificarManifestacion`: esa reparte la bandeja y contesta «no
  // aplica» apenas una persona decide, así que con admitir el proceso la
  // compuerta se abría sola.
  const conPuerta = l.modalidad === 'menor_cuantia'
    || (!!l.radar && huboFaseManifestacion(l.radar.fase, l.radar.fases_previas))
  if (!conPuerta) return libre
  return { permite: false, razon: TEXTO_MANIFESTACION.compuerta_titulo }
}
export const TEXTO_MANIFESTACION = {
  chip_sin_confirmar: 'manifestación abierta · falta la fecha límite',
  tooltip_sin_confirmar:
    'El límite de manifestación no está en los datos abiertos. Hay que tomarlo '
    + 'del portal y registrarlo, o descartar el proceso con motivo.',
  compuerta_titulo:
    'Para trabajar este proceso falta un dato que solo está en el portal: la '
    + 'fecha límite de manifestación de interés.',
  compuerta_registrar: 'Registrar la fecha del portal',
  compuerta_descartar: 'Descartar con motivo',
  // 15 (8-dic-2026): `seccion_llego_tarde` y `subtitulo_llego_tarde` se
  // borraron con el grupo. El subtítulo decía «No había nada que hacer», que
  // es falso cuando solo se infiere que la puerta cerró. Lo que queda es el
  // contador del #316, que sí se apoya en un dato duro: el cierre vencido.
  seccion_no_creadas: 'No entraron a la cola',
  subtitulo_no_creadas:
    'El radar dejó de crear estos documentos porque el cierre de ofertas ya '
    + 'estaba vencido cuando los encontró. Eso sí es un dato, no una '
    + 'inferencia. Es un contador: no hay acción que tomar aquí.',
  seccion_revision: 'Revisión de gerencia',
  // 15 (8-dic-2026, decisión de Giovanny) · El texto lleva el POSIBLEMENTE
  // adelante. Acá cae también el caso inferido —la fase sugiere que la puerta
  // cerró, sin dato que lo pruebe— así que afirmar «se pudo y no se hizo»
  // sería afirmar más de lo que se sabe. Sigue sin nombrar a nadie.
  subtitulo_revision:
    'Posiblemente se podía y no se hizo: la manifestación venció sin registro '
    + 'ni descarte. Gerencia revisa y deja la justificación.',
  accion_revisada: 'Marcar revisada',
} as const

/** Una fila de la cola que ya no se puede trabajar, con su razón. */
export interface FilaSinSalida {
  l: LicitacionConId
  porque: NoAlcanza
}

export interface RepartoRadar {
  /** El origen no les dio fecha. Van ARRIBA: nadie puede priorizarlas solo. */
  sinFecha: LicitacionConId[]
  /** Sin fecha de cierre y con motivo para preguntar: alguien decide. */
  sigueAbierto: LicitacionConId[]
  /** Lo que todavía se puede trabajar, por fecha de cierre. */
  vigentes: LicitacionConId[]
  /**
   * Entraron por lo que dice el objeto, con un código de otra cosa. Van en su
   * propio grupo: hay que leerlos antes de saber si son de NEG.
   */
  porVerificar: LicitacionConId[]
  /**
   * Se podrían trabajar, pero superan lo que NEG puede sola. Van aparte y más
   * abajo: ordenan, no excluyen.
   */
  sobreCapacidad: LicitacionConId[]
  /** Ya no alcanza. NO se esconden: se muestran al final, con el porqué. */
  noAlcanza: FilaSinSalida[]
  /**
   * v1.2 · REVISIÓN DE GERENCIA: estaban abiertos al detectarlos y su plazo
   * pasó sin fecha registrada ni descarte con motivo. **No salen de la
   * vista**: es lo que distingue esta cola de un vencido cualquiera.
   */
  revisionGerencia: LicitacionConId[]
  /** Alguien miró SECOP y «aún no aparece». Se vuelve a preguntar solo. */
  proximos: LicitacionConId[]
  /** Más de 60 días así: sale de «Próximos», con ese motivo. Sin escribir nada. */
  proximosSalieron: LicitacionConId[]
}

/** Capital de trabajo de NEG según el RUP. Por encima, NEG no llega sola. */
export const CAPITAL_DE_TRABAJO_NEG_COP = 1_087_612_740

/** La marca de lo que supera ese capital. Un presupuesto en 0 no se sabe. */
export const TEXTO_SOBRE_CAPACIDAD = 'Supera la capacidad de NEG sola: requiere consorcio'

export function superaCapacidadNeg(l: Pick<Licitacion, 'presupuesto_oficial'>): boolean {
  return l.presupuesto_oficial > CAPITAL_DE_TRABAJO_NEG_COP
}

/**
 * Reparte la cola del radar en tres, y es el ÚNICO criterio de orden de esa
 * sección. Desde el 4-dic-2026 el orden lleva un primer nivel: la zona
 * principal va antes que lo de fuera (`ordenarZonaPrincipalPrimero`), y
 * dentro de cada mitad manda lo de siempre.
 *
 * ── POR QUÉ EL GRUPO DE ABAJO NO ES «VENCIDOS» ───────────────────────
 * Porque «vencido» se queda corto. Medido sobre la cola real con
 * `horas_utiles_dia = 4`: 2 tenían el plazo pasado, pero otros 5 cerraban el
 * mismo día con CERO días hábiles por delante. Esos cinco no están vencidos y
 * son igual de intrabajables. La consecuencia para Karen es la misma, así que
 * el tratamiento es el mismo y lo que cambia es la frase.
 *
 * El umbral no se inventa: lo pone `evaluarVentana`, que existe desde el 1.4.
 *
 * ── POR QUÉ NO SE OCULTAN ──────────────────────────────────────
 * Esconderlos daría la impresión de que el radar no los trajo, y el conteo de
 * lo que llega es justamente lo que se quiere poder mirar. Karen necesita
 * poder CERRAR lo que ya no sirve, no que desaparezca sin que lo vea.
 *
 * ── POR QUÉ LAS SIN FECHA SIGUEN ARRIBA ───────────────────────────
 * `ordenarPorFechaQueGobierna` manda al FINAL lo que no tiene reloj, y para las activas
 * eso es correcto. En el radar hunde justo las filas que nadie puede priorizar
 * solo, y que entraron por un acto deliberado.
 */
export function repartirRadar(
  ls: LicitacionConId[], hoy: string, horasUtilesDia: number,
): RepartoRadar {
  const sinFecha: LicitacionConId[] = []
  const vigentes: LicitacionConId[] = []
  const porVerificar: LicitacionConId[] = []
  const sobreCapacidad: LicitacionConId[] = []
  const noAlcanza: FilaSinSalida[] = []
  const revisionGerencia: LicitacionConId[] = []
  const proximos: LicitacionConId[] = []
  const proximosSalieron: LicitacionConId[] = []
  const sigueAbierto: LicitacionConId[] = []
  for (const l of ls) {
    // Solo baja lo que una PERSONA dijo que no aparece. Lo que está apenas por
    // confirmar se queda en su sitio: la duda no lo esconde.
    if (situacionEnSecop(l, hoy) === 'no_aparece') {
      (demasiadoSinPublicar(l.creado_en, hoy) ? proximosSalieron : proximos).push(l)
      continue
    }
    if (motivoSigueAbierto(l, hoy)) { sigueAbierto.push(l); continue }
    const dudoso = l.radar?.senal === 'obra_con_codigo_ajeno'
      || l.puerta?.por_verificar === true
      || l.radar?.senal === 'objeto_por_verificar'
    const grande = superaCapacidadNeg(l)
    if (sinFechaEnElOrigen(l)) {
      (grande ? sobreCapacidad : dudoso ? porVerificar : sinFecha).push(l)
      continue
    }
    // v1.2 · los dos grupos de la manifestación se evalúan ANTES de
    // `porQueNoAlcanza`, porque los dos caían en «ya no alcanza» y ahí la
    // distinción que importa se perdía: uno es «no se pudo» y el otro es
    // «posiblemente se podía y no se hizo» — con el POSIBLEMENTE adelante,
    // porque acá cae también el caso inferido (decisión de Giovanny,
    // 8-dic-2026). Un vencido cualquiera sigue yendo a `noAlcanza`.
    if (enRevisionDeGerencia(l, hoy)) { revisionGerencia.push(l); continue }
    // 15 (8-dic-2026): acá se desviaba el grupo «llegaron tarde». Ya no
    // existe: el caso inferido sigue de largo y cae en `vigentes` si el
    // tiempo le da, exactamente como cualquier otro proceso.
    const porque = porQueNoAlcanza(l, hoy, horasUtilesDia)
    if (porque) noAlcanza.push({ l, porque })
    else (grande ? sobreCapacidad : dudoso ? porVerificar : vigentes).push(l)
  }
  return {
    sigueAbierto: sigueAbierto.sort(ordenarZonaPrincipalPrimero),
    proximos: proximos.sort(ordenarZonaPrincipalPrimero),
    proximosSalieron: proximosSalieron.sort(ordenarZonaPrincipalPrimero),
    // Zona principal primero en los tres grupos (4-dic-2026): Bogotá y
    // Cundinamarca arriba, y dentro de cada mitad el orden de siempre.
    sinFecha: sinFecha.sort(ordenarZonaPrincipalPrimero),
    vigentes: vigentes.sort(ordenarZonaPrincipalPrimero),
    porVerificar: porVerificar.sort(ordenarZonaPrincipalPrimero),
    sobreCapacidad: sobreCapacidad.sort(ordenarZonaPrincipalPrimero),
    // La más reciente primero: la que acaba de quedar fuera es la que todavía
    // puede importarle a alguien. La zona sigue mandando por encima, pero el
    // desempate va al revés —`b` contra `a`— como antes.
    noAlcanza: noAlcanza.sort((x, y) => {
      const fx = fueraDeZonaPrincipal(x.l) ? 1 : 0
      const fy = fueraDeZonaPrincipal(y.l) ? 1 : 0
      if (fx !== fy) return fx - fy
      return ordenarPorFechaQueGobierna(y.l, x.l)
    }),
    // Zona principal primero, y dentro de cada mitad la más reciente arriba —
    // la que acaba de caer es la que todavía puede importarle a alguien,
    // mismo criterio que `noAlcanza`.
    revisionGerencia: revisionGerencia.sort((x, y) => {
      const fx = fueraDeZonaPrincipal(x) ? 1 : 0
      const fy = fueraDeZonaPrincipal(y) ? 1 : 0
      if (fx !== fy) return fx - fy
      return ordenarPorFechaQueGobierna(y, x)
    }),
  }
}

// ── La medición de capacidad: cuántas se vencen ESPERANDO ───────────────

/**
 * ¿Este proceso llegó YA VENCIDO?
 *
 * Son dos casos distintos y conviene no mezclarlos:
 *  · **nació vencido** — el plazo ya había pasado cuando el radar lo trajo.
 *    Karen no pudo hacer nada: es ruido en su bandeja.
 *  · **se venció esperando** — entró vivo y murió en la cola. Eso SÍ es
 *    información suya.
 */
export function nacioVencida(l: Pick<Licitacion, 'cronograma' | 'creado_en'>): boolean {
  const cierre = cierreIsoDe(l)
  const nacio = l.creado_en?.toDate?.()
  if (!cierre || !nacio) return false
  return cierre < isoLocal(nacio)
}

/**
 * ¿Se venció ESPERANDO en la cola? Entró viva y el plazo pasó mientras estaba.
 *
 * ── SE DERIVA, NO SE ACUMULA ────────────────────────────────────
 * `creado_en` y `cronograma.cierre` ya están en el documento, así que esta
 * cifra se calcula en cualquier momento y HACIA ATRÁS. No hace falta un
 * contador que alguien tenga que acordarse de incrementar — y un contador
 * incrementado es, además, un dato que no se puede auditar contra nada.
 *
 * Sobrevive al triage: una que se venció esperando y después se descartó sigue
 * teniendo sus dos fechas, y sigue contando. Que es lo correcto: se venció.
 */
export function vencioEsperando(
  l: DatosSinOfertas & Pick<Licitacion, 'creado_en'>, hoy: string,
): boolean {
  const cierre = cierreIsoDe(l)
  if (!cierre || cierre >= hoy || sinOfertasAun(l, hoy) !== null) return false
  return !nacioVencida(l)
}

export interface CapacidadSemanal {
  /** Se vencieron esperando dentro de la ventana mirada. */
  vencidas_esperando: number
  /** Llegaron ya vencidas en la misma ventana. Ruido, no capacidad. */
  nacieron_vencidas: number
  dias: number
}

/**
 * Cuántas se vencieron esperando en los últimos `dias`, y cuántas llegaron ya
 * muertas. Separadas a propósito: la primera mide si la bandeja se está
 * trabajando o acumulando; la segunda mide el ruido del origen.
 *
 * Se cuenta sobre la fecha de CIERRE, que es cuando el proceso murió.
 */
export function capacidadSemanal(
  ls: LicitacionConId[], hoy: string, dias = 7,
): CapacidadSemanal {
  const desde = isoLocal(new Date(Date.parse(`${hoy}T12:00:00`) - dias * 86_400_000))
  let vencidas_esperando = 0
  let nacieron_vencidas = 0
  for (const l of ls) {
    // Los de prueba no miden nada.
    if (l.de_prueba === true) continue
    const cierre = cierreIsoDe(l)
    if (!cierre || cierre >= hoy || cierre < desde) continue
    if (nacioVencida(l)) nacieron_vencidas++
    else vencidas_esperando++
  }
  return { vencidas_esperando, nacieron_vencidas, dias }
}

export interface RepartoCapacidad {
  /** Las que caben en la semana, en orden de trabajo. */
  dentro: LicitacionConId[]
  /** Las que no caben. Se muestran atenuadas, no se esconden. */
  fuera: LicitacionConId[]
  /** Las que el semáforo frena (rojas sin override): no compiten por cupo. */
  frenadas: LicitacionConId[]
  capacidad: number
}

/**
 * Reparte las activas contra el tope semanal.
 *
 * Orden de precedencia:
 *  1. Las que tienen `capacidad_manual.en_capacidad === true` entran SIEMPRE
 *     (alguien decidió a mano que van).
 *  2. Las que lo tienen en `false` quedan fuera SIEMPRE (alguien las bajó).
 *  3. El resto se ordena por cierre y llena los cupos que queden.
 *
 * Si las fijadas a mano superan el tope, el tope se respeta como INFORMACIÓN
 * pero no se recorta la decisión humana: `dentro` puede exceder `capacidad` y
 * la UI lo dice. Recortar en silencio una decisión explícita sería peor que
 * mostrar que se pasaron.
 */
export function repartirPorCapacidad(
  activas: LicitacionConId[], capacidad: number,
): RepartoCapacidad {
  const cupos = Math.max(0, Math.floor(capacidad))
  const frenadas: LicitacionConId[] = []
  const compiten: LicitacionConId[] = []

  for (const l of activas) {
    (compitePorCupo(l) ? compiten : frenadas).push(l)
  }
  compiten.sort(ordenarPorFechaQueGobierna)

  const fijadasDentro = compiten.filter(l => l.capacidad_manual?.en_capacidad === true)
  const fijadasFuera = compiten.filter(l => l.capacidad_manual?.en_capacidad === false)
  const libres = compiten.filter(l => l.capacidad_manual == null)

  const restantes = Math.max(0, cupos - fijadasDentro.length)
  const dentro = [...fijadasDentro, ...libres.slice(0, restantes)].sort(ordenarPorFechaQueGobierna)
  const fuera = [...libres.slice(restantes), ...fijadasFuera].sort(ordenarPorFechaQueGobierna)

  return { dentro, fuera, frenadas: frenadas.sort(ordenarPorFechaQueGobierna), capacidad: cupos }
}

// ── Intercambio de cupo ──────────────────────────────────────────────────────

export interface ParPatchIntercambio {
  /** Patch para la que ENTRA a la capacidad. */
  entra: { id: string; patch: Record<string, unknown> }
  /** Patch para la que SALE. */
  sale: { id: string; patch: Record<string, unknown> }
}

/**
 * Plan del intercambio de cupo: una entra, otra sale, en UN solo writeBatch.
 *
 * Los dos documentos quedan apuntándose (`intercambio_con`), así que la
 * pregunta "¿por qué esta y no aquella?" se responde desde cualquiera de los
 * dos lados. Motivo OBLIGATORIO: un intercambio sin razón escrita es
 * exactamente el dato que nadie recuerda después.
 *
 * Devuelve `null` si el movimiento no tiene sentido (misma licitación, motivo
 * vacío, actor sin uid, o alguna de las dos no está activa).
 */
export function planIntercambioCupo(
  entra: LicitacionConId, sale: LicitacionConId,
  actor: { uid: string }, ahora: Timestamp, motivo: string,
): ParPatchIntercambio | null {
  if (entra.id === sale.id) return null
  if (!actor.uid.trim()) return null
  if (!motivo.trim()) return null
  if (seccionDe(entra) !== 'activas' || seccionDe(sale) !== 'activas') return null
  // Sacar una que el semáforo ya frena no libera cupo: no ocupaba ninguno.
  if (!compitePorCupo(sale)) return null

  const base = { por: actor.uid, en: ahora, motivo: motivo.trim() }
  return {
    entra: {
      id: entra.id,
      patch: {
        capacidad_manual: { ...base, en_capacidad: true, intercambio_con: sale.id },
        actualizado_por: actor.uid,
        actualizado_en: ahora,
      },
    },
    sale: {
      id: sale.id,
      patch: {
        capacidad_manual: { ...base, en_capacidad: false, intercambio_con: entra.id },
        actualizado_por: actor.uid,
        actualizado_en: ahora,
      },
    },
  }
}

/** Patch para soltar una fijación manual y volver al orden por cierre. */
export function patchLiberarCupo(actor: { uid: string }, ahora: Timestamp) {
  if (!actor.uid.trim()) return null
  return {
    capacidad_manual: null,
    actualizado_por: actor.uid,
    actualizado_en: ahora,
  }
}

// ── Filtros de la bandeja ────────────────────────────────────────────────────

/** Búsqueda de texto sobre lo que alguien recordaría de un proceso. */
export function coincideBusqueda(l: LicitacionConId, q: string): boolean {
  const t = q.trim().toLowerCase()
  if (t === '') return true
  const campos = [
    l.numero_proceso, l.consecutivo, l.objeto,
    l.entidad.nombre ?? '', l.entidad.ciudad, l.id_secop ?? '',
  ]
  return campos.some(c => c.toLowerCase().includes(t))
}

// ── Filtro por asignación (Cambio A, 26-dic-2026) ──────────────────────────

export type FiltroAsignacion = 'todos' | 'mios' | 'sin_asignar'

export const FILTROS_ASIGNACION: FiltroAsignacion[] = ['todos', 'mios', 'sin_asignar']

export const FILTRO_ASIGNACION_LABEL: Record<FiltroAsignacion, string> = {
  todos: 'Todos',
  mios: 'Míos',
  sin_asignar: 'Sin asignar',
}

/**
 * Lo que la bandeja DICE sobre lo que significa asignar.
 *
 * Los rótulos de los pills no cambian —son cortos y ya se aprendieron—, pero
 * solos mienten por omisión: «Sin asignar» se lee como «nadie lo trabaja», y no
 * es eso. Hoy todos los procesos son de Karen; la asignación marca cuál va
 * primero. La aclaración va UNA vez junto a los filtros, no repetida por fila.
 */
export const TEXTO_ASIGNACION = {
  aclaracion:
    'Asignar es dar PRIORIDAD, no repartir: un proceso «sin asignar» también '
    + 'se trabaja — solo que nadie lo puso de primero.',
  /** Encabezado del grupo que va arriba cuando quien mira tiene prioridades. */
  grupo_prioritarios: 'Prioritarios para ti',
  /** Marca de la fila. Se completa con quién asignó. */
  chip_prioritario: 'Prioritario',
} as const

/**
 * ¿Entra este proceso en el filtro de asignación elegido?
 *
 * ⚠ ALCANCE OPERATIVO, NO FRONTERA DE CONFIDENCIALIDAD. Esto filtra en el
 * cliente sobre una colección que los cinco roles del módulo pueden LEER
 * entera (`read: gestionaLicitaciones()`). Sirve para que cada quien trabaje
 * sobre lo suyo, no para ocultarle nada a nadie. Angostar el `read` por
 * documento rompería toda consulta de lista que no venga filtrada exactamente
 * igual —la de gerencia incluida—, porque Firestore evalúa la regla documento
 * a documento y niega la consulta completa; eso sería otro cambio, bastante
 * más grande. La frontera dura que SÍ existe hoy es la económica: `economia`
 * es subcolección aparte y `operacion_comercial` no entra.
 *
 * `mios` y `sin_asignar` se apoyan en `tieneAsignacionFormal`, no en
 * `responsable_uid`: ver `RegistroAsignacion`. Consecuencia buscada — los
 * históricos importados, que traen el uid de quien corrió la migración, caen
 * en «Sin asignar», que es la verdad.
 */
export function coincideAsignacion(
  l: LicitacionConId, filtro: FiltroAsignacion, uid: string | undefined,
): boolean {
  if (filtro === 'todos') return true
  const formal = tieneAsignacionFormal(l)
  if (filtro === 'sin_asignar') return !formal
  return formal && uid != null && uid !== '' && l.responsable_uid === uid
}

/**
 * Con qué filtro ABRE la bandeja: **siempre «Todos», para todo el mundo.**
 *
 * ── POR QUÉ ES UNA CONSTANTE Y YA NO UNA FUNCIÓN (26-dic-2026) ──────────────
 *
 * Antes esto era `filtroAsignacionInicial(rol, tieneAlgunoAsignado)` y abría en
 * «Míos» para `operacion_comercial` con algo asignado. Partía de leer la
 * asignación como REPARTO: si algo es de Karen, lo demás es de otro.
 *
 * El área no trabaja así, y eso es lo que corrige este bloque. **Hoy todos los
 * procesos son de Karen**, asignados o no; cuando entren más comerciales se
 * repartirán. Asignar significa PRIORIDAD: Pedro revisa, y si admite uno se lo
 * pasa como prioritario. Abrir en «Míos» le tapaba a Karen el resto de su
 * propio trabajo justo al recibir la primera prioridad — el daño exacto que la
 * función intentaba evitar con una bandeja vacía, pero al revés: una bandeja
 * que parece completa y no lo está es peor que una que se ve vacía.
 *
 * «Míos» y «Sin asignar» siguen como FILTROS. Lo que deja de existir es que
 * alguno se encienda solo.
 */
export const FILTRO_ASIGNACION_INICIAL: FiltroAsignacion = 'todos'

/**
 * Lo asignado a quien mira, ARRIBA; lo demás, en su orden de siempre.
 *
 * No es un filtro ni un reparto: es un ORDEN. Los dos grupos se pintan, uno
 * encima del otro, y la suma es exactamente lo que entró.
 *
 *  · `prioritarios` — asignación FORMAL a `uid`, de cierre más próximo primero.
 *    La formalidad importa: el `responsable_uid` de un histórico es el uid de
 *    quien corrió la importación (ver `tieneAsignacionFormal`), y tratarlo como
 *    prioridad pondría arriba trescientos procesos que nadie priorizó.
 *  · `resto` — TODO lo demás, **sin reordenar**. Quien lo llama ya decidió su
 *    orden (capacidad, cierre, los tres grupos del radar) y esto no se lo pisa.
 *
 * Sin `uid` no hay nada que priorizar: todo cae en `resto`, intacto.
 */
export interface RepartoPrioridad {
  prioritarios: LicitacionConId[]
  resto: LicitacionConId[]
}

export function repartirPorPrioridad(
  ls: readonly LicitacionConId[], uid: string | undefined,
): RepartoPrioridad {
  if (uid == null || uid === '') return { prioritarios: [], resto: [...ls] }
  const prioritarios: LicitacionConId[] = []
  const resto: LicitacionConId[] = []
  for (const l of ls) {
    if (tieneAsignacionFormal(l) && l.responsable_uid === uid) prioritarios.push(l)
    else resto.push(l)
  }
  prioritarios.sort(ordenarPorFechaQueGobierna)
  return { prioritarios, resto }
}

/** `true` si el proceso es una PRIORIDAD de quien mira (marca de la fila). */
export function esPrioritarioPara(
  l: Pick<Licitacion, 'responsable_uid' | 'asignacion_registro'>,
  uid: string | undefined,
): boolean {
  return uid != null && uid !== ''
    && tieneAsignacionFormal(l) && l.responsable_uid === uid
}

/**
 * Conteo por sección, para los pills con contador.
 *
 * Incluye `fuera_de_bandeja`, que NO se pinta: el conteo es total a propósito
 * —la suma de las entradas es la colección entera— y eso es lo que permite
 * verificar que al sacar lo anterior al panel no se perdió nada.
 */
export function contarSecciones(
  ls: LicitacionConId[], hoy: string = isoLocal(new Date()),
): Record<SeccionBandeja, number> {
  const out: Record<SeccionBandeja, number> = {
    radar: 0, activas: 0, descartadas: 0, cerradas: 0, fuera_de_bandeja: 0,
    vencidas: 0, canceladas: 0,
  }
  for (const l of ls) out[seccionDe(l, hoy)]++
  return out
}

/** Estados que la bandeja considera "en juego" (útil para tests y queries). */
export const ESTADOS_ACTIVOS_BANDEJA: EstadoLicitacion[] = [
  'detectada', 'en_evaluacion', 'en_preparacion', 'manifestada', 'presentada',
]

/**
 * Color del chip de la SEÑAL del radar (Tailwind). Sin azules.
 *
 * El color dice CUÁNTO respalda la entrada, no qué tan urgente es:
 *  · verde  — el código lo respalda (familia del RUP, o clase con el texto de
 *             acuerdo).
 *  · ámbar  — entró por EVIDENCIA de adjudicación y el texto no dijo nada:
 *             merece una segunda mirada, y `RUIDO_LEXICO` no aplica.
 *  · gris   — solo el texto, o una señal que no se persiste.
 */
export const SENAL_CHIP: Record<SenalClasificacion, string> = {
  codigo_en_familia: 'bg-emerald-100 text-emerald-800',
  codigo_en_clase_con_texto: 'bg-emerald-50 text-emerald-700',
  codigo_en_clase_sin_texto: 'bg-amber-100 text-amber-800',
  texto_coincide: 'bg-gray-100 text-gray-700',
  // Ámbar: es el cajón de menor confianza, y se tiene que ver distinto del
  // verde de los que entraron por código principal.
  codigo_en_secundarios: 'bg-amber-100 text-amber-800',
  obra_con_codigo_ajeno: 'bg-amber-100 text-amber-800',
  codigo_fuera_de_familia: 'bg-gray-100 text-gray-600',
  // Gris como los demás descartes: no es una alerta, es una decisión tomada.
  codigo_en_clase_excluida: 'bg-gray-100 text-gray-600',
  texto_vetado: 'bg-gray-100 text-gray-600',
  sin_codigo_ni_texto: 'bg-gray-100 text-gray-600',
  fuera_de_territorio: 'bg-gray-100 text-gray-600',
  // Gris: una decisión de alcance tomada, igual que la de clase.
  objeto_fuera_de_alcance: 'bg-gray-100 text-gray-600',
  // Ámbar, y es el único descarte que lo lleva: esto NO es una decisión sino
  // una duda abierta, y es el único que pide algo de una persona. Pintarlo
  // gris con los demás sería enterrar justo lo que hay que mirar.
  objeto_por_verificar: 'bg-amber-100 text-amber-800',
}

/** Color del chip del semáforo (Tailwind). Sin azules — manual de marca. */
export const SEMAFORO_CHIP: Record<Semaforo, string> = {
  verde: 'bg-emerald-100 text-emerald-800',
  amarillo: 'bg-amber-100 text-amber-800',
  rojo: 'bg-red-100 text-red-700',
}
