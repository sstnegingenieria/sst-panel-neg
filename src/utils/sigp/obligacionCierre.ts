/**
 * LA OBLIGACIÓN DE CIERRE CERCANO — punto 6 de la entrega de Licitaciones.
 *
 * Diseño aprobado: `docs/diseno-obligacion-cierre.md`. Umbral y destinatarios
 * los fijó Giovanny el 3-dic-2026: a **3 días hábiles** del cierre se avisa a
 * `gerencia_general` y `admin`; a **1 día hábil** escala a
 * `gerencia_administrativa`; los destinatarios se resuelven por **ROL**, nunca
 * por UID.
 *
 * ── PURO ────────────────────────────────────────────────────────────────────
 *
 * CERO Firestore, CERO React, CERO `Date` local. Todo entra y sale como datos:
 * fechas ISO 'YYYY-MM-DD', listas de usuarios ya proyectadas a `{uid, rol,
 * estado}` y la proyección del aviso tal como está guardada. La Cloud Function
 * (`functions-radar/src/obligacion.ts`) lee, llama acá y escribe lo que este
 * módulo devuelve — no improvisa.
 *
 * ── LAS DOS COSAS QUE HACE, Y LA SEGUNDA IMPORTA TANTO COMO LA PRIMERA ──────
 *
 *  1. **Avisa** antes de que el plazo se cierre.
 *  2. **Deja escrito el no-movimiento** cuando el plazo se cierra igual (T0).
 *     Un proceso que nadie movió no deja registro de no haberse movido: eso es
 *     lo que impidió contar las manifestadas que nunca llegaron a presentada
 *     (`docs/lo-que-el-registro-no-sabe.md`). El silencio no es un dato; T0 lo
 *     convierte en uno.
 *
 * ── QUÉ APAGA EL AVISO (y qué no) ───────────────────────────────────────────
 *
 * Solo un MOVIMIENTO CON NOMBRE: que el proceso SALGA del conjunto vigilado.
 * Presentar (`estado -> presentada`) o descartar (`-> descartada` con
 * `motivo_descarte` del vocabulario cerrado, invariante 1) — las dos cosas
 * exigen `actualizado_por` real. Se DERIVA del estado, igual que
 * `esLicitacionActiva`: no hay bandera «aviso atendido», que sería exactamente
 * la casilla de «visto» que Giovanny prohibió.
 *
 * `leido: true` en la notificación NO apaga nada. Sirve para medir lectura; si
 * el proceso sigue vigilado y `útiles <= 1`, mañana vuelve a sonar.
 */
import {
  ESTADOS_LICITACION, esLicitacionActiva,
} from '../../types/sigp/licitacion'
import type { EstadoLicitacion } from '../../types/sigp/licitacion'
import type { Rol } from '../../types/sigp/roles'
import {
  diaSemanaDe, fechaIsoAUtc, sumarDias, festivosDe, nacioVencidaEntreDias, diaEnBogota,
} from './calendarioColombia'
import { TEXTO_PUBLICACION } from './publicacionSecop'

// ── 1 · Qué se vigila ───────────────────────────────────────────────────────

/**
 * El conjunto vigilado se DERIVA del modelo de estados; no es una segunda
 * lista que haya que mantener. Si mañana nace un estado nuevo, entra o sale
 * solo.
 *
 * → `detectada` · `en_evaluacion` · `en_preparacion` · `manifestada`
 *
 * El punto se llama «obligación en `manifestada`», pero colgar la vigilancia
 * de ese estado la rompe en el caso que la motivó: **CATAM se quedó en
 * `detectada`** aunque NEG sí había manifestado — la manifestación ocurrió por
 * fuera del panel y el estado nunca se movió.
 *
 * Qué queda fuera y por qué:
 *  · `presentada` — ya se presentó: el aviso no tiene nada que pedir.
 *  · `descartada` — hay una decisión con nombre y motivo; avisar la
 *    desautorizaría (y `ESTADOS_INACTIVOS` ya la incluye, invariante 2).
 *  · los cinco terminales duros — el proceso terminó.
 */
export const ESTADOS_VIGILADOS: EstadoLicitacion[] = ESTADOS_LICITACION
  .filter((e) => esLicitacionActiva(e) && e !== 'presentada')

/** ¿El proceso sigue en el conjunto vigilado? Derivado del estado, nada más. */
export const sigueVigilado = (estado: EstadoLicitacion): boolean =>
  ESTADOS_VIGILADOS.includes(estado)

// ── 2 · Días hábiles con festivos colombianos ───────────────────────────────

/**
 * ¿Es día hábil PARA UN PLAZO DE LICITACIÓN?
 *
 * ⚠ Esto NO usa `JORNADA` de `calendarioColombia.ts`. Ese archivo modela el
 * cronograma de obra al estilo SENA, donde el **sábado vale media jornada**.
 * Para un plazo de licitación el sábado NO es día hábil: ninguna entidad
 * recibe ofertas el sábado. Se usa el CALENDARIO (los festivos calculados por
 * la Ley 51 de 1983) y no el modelo de jornada.
 */
export function esDiaHabilLicitacion(iso: string, festivos: Set<string>): boolean {
  if (fechaIsoAUtc(iso) === null) return false
  const d = diaSemanaDe(iso)            // 0 = domingo … 6 = sábado
  return d >= 1 && d <= 5 && !festivos.has(iso)
}

/** Set de festivos que cubre el rango [aIso, bIso] (pide solo los años justos). */
export function festivosEntre(aIso: string, bIso: string): Set<string> {
  const set = new Set<string>()
  const a0 = Number(aIso.slice(0, 4))
  const a1 = Number(bIso.slice(0, 4))
  if (!Number.isFinite(a0) || !Number.isFinite(a1)) return set
  for (let a = Math.min(a0, a1); a <= Math.max(a0, a1); a++) {
    for (const f of festivosDe(a)) set.add(f.fecha)
  }
  return set
}

/** Tope de seguridad del bucle: un cierre a más de 2 años no se cuenta día a día. */
const TOPE_DIAS_CALENDARIO = 800

/**
 * DÍAS HÁBILES ÚTILES hasta el cierre: los días hábiles del intervalo
 * **[desde , hasta)** — `desde` INCLUIDO, `hasta` EXCLUIDO.
 *
 * ── POR QUÉ NO USA `diasHabilesEntre` DE `ventanaLicitacion.ts` ─────────────
 *
 * Porque esa función **no conoce los festivos colombianos**: cuenta lunes a
 * viernes y su propio comentario lo declara como *sesgo permisivo*. Una semana
 * con festivo se ve más holgada de lo que es. **Un aviso con sesgo permisivo
 * es un aviso que llega tarde — y llegar tarde es exactamente la falla que
 * este punto existe para cerrar.**
 *
 * ── POR QUÉ EL DÍA DE CIERRE SE EXCLUYE ────────────────────────────────────
 *
 * SECOP publica `fecha_de_recepcion_de` como fecha flotante
 * (`'2026-10-02T00:00:00.000'`) y el panel la interpreta como hora civil de
 * Colombia: el instante guardado es **la medianoche del día de cierre**. La
 * hora real (típicamente la tarde) NO está en la fuente. Lectura
 * conservadora: si la medianoche fuera literal, el proceso cerró antes de que
 * el día empezara, así que el día de cierre se cuenta como NO disponible.
 *
 * Equivocarse hacia «queda menos tiempo» cuesta un aviso de más. Equivocarse
 * hacia «queda más tiempo» cuesta el proceso. **La asimetría manda.**
 *
 * `null` si alguna fecha es inválida. `0` si `hasta <= desde`.
 */
export function diasHabilesLicitacion(desdeIso: string, hastaIso: string): number | null {
  if (fechaIsoAUtc(desdeIso) === null || fechaIsoAUtc(hastaIso) === null) return null
  if (hastaIso <= desdeIso) return 0
  const festivos = festivosEntre(desdeIso, hastaIso)
  let dias = 0
  let cursor = desdeIso
  for (let i = 0; i < TOPE_DIAS_CALENDARIO && cursor < hastaIso; i++) {
    if (esDiaHabilLicitacion(cursor, festivos)) dias++
    cursor = sumarDias(cursor, 1)
  }
  return dias
}

/** El siguiente día hábil ESTRICTAMENTE posterior a `iso`. */
export function siguienteDiaHabil(iso: string): string {
  const festivos = festivosEntre(iso, sumarDias(iso, 30))
  let cursor = sumarDias(iso, 1)
  for (let i = 0; i < 30; i++) {
    if (esDiaHabilLicitacion(cursor, festivos)) return cursor
    cursor = sumarDias(cursor, 1)
  }
  return cursor
}

// ── 3 · Los umbrales ────────────────────────────────────────────────────────

/** `T3` heads-up · `T1` escalado · `T0` el cierre pasó sin movimiento. */
/**
 * Los niveles del CIERRE (T) y los de la MANIFESTACIÓN (M).
 *
 * Son dos ejes, no una escala: un mismo proceso puede estar a tres días
 * hábiles de su plazo de manifestación y a tres semanas de su cierre. Por eso
 * `M3`/`M1` no se intercalan con `T3`/`T1` — se planean aparte y se marcan
 * aparte. Que compartan la proyección no los mezcla: está indexada por nivel.
 *
 * NO HAY `M0`, y es deliberado. `T0` dice «cerró sin movimiento» y es un
 * reproche; una manifestación vencida no necesita reproche porque la bandeja
 * ya lo dice sola —el proceso cae en «Se vencieron»— y un aviso de «ya no
 * alcanzaste» no habilita ninguna acción.
 */
export type NivelAviso = 'T3' | 'T1' | 'T0' | 'M3' | 'M1'

export const NIVELES_AVISO: NivelAviso[] = ['T3', 'T1', 'T0', 'M3', 'M1']

/** Los del cierre, en orden de urgencia creciente. */
export const NIVELES_CIERRE: NivelAviso[] = ['T3', 'T1', 'T0']

/** Los de la manifestación. */
export const NIVELES_MANIFESTACION: NivelAviso[] = ['M3', 'M1']

/**
 * Los umbrales aprobados el 3-dic-2026.
 *
 * Son `<=`, NO `==`. Con `==` un festivo —o una corrida que no pudo correr—
 * salta el umbral y el aviso **nunca** sale. Con `<=` más idempotencia por
 * nivel, el aviso sale tarde pero sale.
 */
export const UMBRAL_T3 = 3
export const UMBRAL_T1 = 1

/**
 * DESTINATARIOS POR ROL. Nunca un UID en el código: la prueba de que esto
 * funciona es cambiar la persona que tiene el rol y ver que el aviso sigue
 * llegando sin tocar el aviso.
 *
 * T0 avisa a los tres, igual que T1: si el plazo se cerró sin que nadie
 * moviera el proceso, eso lo tiene que ver quien escala.
 */
/**
 * ── `operacion_comercial` ENTRA EN LOS TRES NIVELES (26-dic-2026) ───────────
 *
 * Hasta hoy el aviso de cierre solo le llegaba a la gerencia, que es quien
 * supervisa. Pero quien tiene que MOVERSE antes del plazo es el frente
 * comercial, y no veía nada: la campana se habilita con esta misma lista
 * (`ROLES_DESTINATARIOS` sale de aquí), así que sin estar en ella no había
 * avisos que leer. La gerencia conserva su vista íntegra; esto suma, no quita.
 *
 * ENTRA EN T3 Y T1, NO EN T0, y la distinción es deliberada. T3 y T1 son
 * avisos ACCIONABLES —«quedan 3 días hábiles», «es el último día»—: sirven
 * para que alguien se mueva, y quien se mueve es el comercial. T0 es otra
 * cosa: dice «cerró sin movimiento», y eso es un REPROCHE, no una alerta.
 * Un reproche va a quien supervisa, no a quien es supervisado; mandárselo al
 * propio frente comercial convierte una herramienta de trabajo en una boleta.
 * La guarda que lo prohíbe estaba escrita en los tests desde antes y se
 * respeta: `plan.roles` de T0 sigue sin `operacion_comercial`.
 *
 * ⚠ LÍMITE CONOCIDO, Y NO ES MENOR: el aviso le llega por TODOS los procesos
 * vigilados, no solo por los suyos. Hoy no se puede acotar porque una
 * licitación NO TIENE CAMPO DE ASIGNACIÓN —no existe `asignado_a`—, así que
 * «sus procesos» no es expresable todavía. Cuando la asignación exista, este
 * es el primer sitio que hay que acotar.
 */
export const ROLES_POR_NIVEL: Record<NivelAviso, Rol[]> = {
  T3: ['gerencia_general', 'admin', 'operacion_comercial'],
  T1: ['gerencia_general', 'admin', 'gerencia_administrativa', 'operacion_comercial'],
  T0: ['gerencia_general', 'admin', 'gerencia_administrativa'],
  // Los mismos destinatarios que el cierre (27-dic-2026): manifestar interés
  // es una acción del frente comercial con supervisión de gerencia, igual que
  // presentar. `M3`/`M1` calcan a `T3`/`T1`.
  M3: ['gerencia_general', 'admin', 'operacion_comercial'],
  M1: ['gerencia_general', 'admin', 'gerencia_administrativa', 'operacion_comercial'],
}

/**
 * El rol de RESPALDO cuando un rol destinatario no tiene ningún usuario
 * activo. Un canal roto tiene que verse roto: el aviso no se pierde en
 * silencio, queda en `destinatarios_faltantes` y le llega a `admin`.
 */
export const ROL_RESPALDO: Rol = 'admin'

/**
 * Nivel que le corresponde HOY a un proceso vigilado, o `null` si todavía no
 * cruza ningún umbral.
 *
 * Se devuelve el MÁS URGENTE que aplica, no todos: con `útiles = 1` aplican
 * T3 y T1 a la vez, y mandar los dos el mismo día es ruido, no urgencia. El
 * T3 que quedó atrás no desaparece del registro: se marca como superado (ver
 * `planearAviso`), porque «por qué T3 nunca salió» es la pregunta que nadie
 * recuerda tres meses después.
 */
/**
 * Estados en los que todavía falta manifestar. Fuera de estos el aviso se
 * APAGA: manifestada ya cumplió, y descartada o presentada salieron del juego.
 * Es exactamente lo que pide «los avisos se apagan al manifestar o descartar»,
 * y se apagan solos, sin marca que mantener.
 */
export const ESTADOS_CON_MANIFESTACION_PENDIENTE: EstadoLicitacion[] = [
  'detectada', 'en_evaluacion', 'en_preparacion',
]

/**
 * El nivel del aviso de MANIFESTACIÓN, o `null`.
 *
 * Mismos umbrales que el cierre (3 y 1 día hábil) y misma razón para que sean
 * `<=`: con `==`, un festivo o una corrida caída saltan el umbral y el aviso
 * nunca sale.
 *
 * Vencida NO genera nivel: no hay `M0` (ver `NivelAviso`). Y el día del límite
 * cuenta como vivo, con `utiles = 0` → `M1`: ese es el aviso más importante de
 * los dos, porque es el último momento en que manifestar sirve de algo.
 */
export function nivelDeAvisoManifestacion(
  utiles: number | null, vencida: boolean,
): NivelAviso | null {
  if (vencida) return null
  if (utiles === null) return null
  if (utiles <= UMBRAL_T1) return 'M1'
  if (utiles <= UMBRAL_T3) return 'M3'
  return null
}

export function nivelDeAviso(
  utiles: number | null, cierreVencido: boolean, nacioVencido: boolean,
): NivelAviso | null {
  // El que NACIO vencido no genera NINGUN nivel, ni T0 ni T1: no hubo plazo
  // que incumplir. El parametro es OBLIGATORIO a proposito — con un default
  // `false`, un futuro llamador se olvidaria de pasarlo y el aviso volveria
  // en silencio; asi el compilador nombra cada sitio.
  if (nacioVencido) return null
  if (cierreVencido) return 'T0'
  if (utiles === null) return null
  if (utiles <= UMBRAL_T1) return 'T1'
  if (utiles <= UMBRAL_T3) return 'T3'
  return null
}

// ── 4 · Resolución de destinatarios ─────────────────────────────────────────

/**
 * LO ÚNICO QUE LA OBLIGACIÓN LEE DE `users`.
 *
 * Tres campos, y de los tres **solo `uid` y `rol` viajan a lo que se escribe**
 * (`estado` se usa para filtrar y se queda acá). Ni nombre, ni email, ni
 * teléfono, ni cédula, ni documentos, ni obras asignadas: nada personal entra
 * al aviso ni a la proyección. Hay un test que lo fija contra un documento de
 * `users` lleno de datos personales.
 *
 * La cuenta de servicio de la obligación (`avisos-licitacion@`) lee `users`
 * ÚNICAMENTE para esto.
 */
export interface UsuarioParaAviso {
  uid: string
  rol: string
  estado: string
}

/** Las tres claves de `UsuarioParaAviso`, para que el test las fije. */
export const CAMPOS_USUARIO_LEIDOS: readonly ['uid', 'rol', 'estado'] = ['uid', 'rol', 'estado']

/** Proyecta un documento de `users` a lo mínimo, descartando todo lo demás. */
export function proyectarUsuario(uid: string, raw: Record<string, unknown>): UsuarioParaAviso {
  return {
    uid,
    rol: typeof raw.rol === 'string' ? raw.rol : '',
    estado: typeof raw.estado === 'string' ? raw.estado : '',
  }
}

export interface Destinatarios {
  /** UIDs a los que se escribe el aviso, sin repetidos y ordenados. */
  uids: string[]
  /** Roles que SÍ se resolvieron a por lo menos un usuario activo. */
  roles: Rol[]
  /** Roles pedidos que NO tienen ningún usuario activo. */
  faltantes: Rol[]
  /** `true` si se usó el respaldo `admin` por roles faltantes. */
  uso_respaldo: boolean
  /** `true` si NO quedó ningún destinatario: el canal está roto. */
  canal_roto: boolean
}

/**
 * Resuelve los destinatarios de un nivel por ROL, filtrando `estado: 'activo'`.
 *
 * Si un rol no tiene ningún usuario activo, el aviso de ese rol **no se pierde
 * en silencio**: el rol queda en `faltantes` y se avisa a `admin` (respaldo).
 * Si tampoco hay `admin` activo, `canal_roto` queda en `true` y eso se escribe
 * en la corrida y en la proyección.
 */
export function resolverDestinatarios(
  usuarios: readonly UsuarioParaAviso[], rolesPedidos: readonly Rol[],
): Destinatarios {
  const activos = usuarios.filter((u) => u.estado === 'activo')
  const porRol = (r: Rol) => activos.filter((u) => u.rol === r).map((u) => u.uid)

  const uids = new Set<string>()
  const roles: Rol[] = []
  const faltantes: Rol[] = []

  for (const r of rolesPedidos) {
    const encontrados = porRol(r)
    if (encontrados.length === 0) { faltantes.push(r); continue }
    roles.push(r)
    for (const uid of encontrados) uids.add(uid)
  }

  // Respaldo: los roles faltantes no se pierden — se avisa a `admin`.
  let uso_respaldo = false
  if (faltantes.length > 0 && !rolesPedidos.includes(ROL_RESPALDO)) {
    const respaldo = porRol(ROL_RESPALDO)
    if (respaldo.length > 0) {
      uso_respaldo = true
      if (!roles.includes(ROL_RESPALDO)) roles.push(ROL_RESPALDO)
      for (const uid of respaldo) uids.add(uid)
    }
  } else if (faltantes.length > 0 && rolesPedidos.includes(ROL_RESPALDO)) {
    // `admin` ya estaba pedido: si se resolvió, ÉL es el respaldo de hecho.
    uso_respaldo = roles.includes(ROL_RESPALDO)
  }

  return {
    uids: [...uids].sort(),
    roles,
    faltantes,
    uso_respaldo,
    canal_roto: uids.size === 0,
  }
}

// ── 5 · El texto del aviso ──────────────────────────────────────────────────

/**
 * LA DECLARACIÓN DE LA HORA, literal y en TODO aviso.
 *
 * La hora de cierre no está en la fuente: SECOP publica solo la fecha y el
 * panel la guarda como la medianoche del día de cierre. Un aviso que no lo
 * diga invita a confiar en un plazo que el sistema no conoce.
 */
export const DECLARACION_HORA =
  'La hora de cierre no se conoce: el portal publica solo la fecha. '
  + 'Este aviso asume lo más temprano posible del día de cierre. '
  + 'Confirmar la hora en el portal antes de confiar en el plazo.'

/** Etiqueta legible de cada estado vigilado, para el cuerpo del aviso. */
const ESTADO_LEGIBLE: Partial<Record<EstadoLicitacion, string>> = {
  detectada: 'detectada',
  en_evaluacion: 'en evaluación',
  en_preparacion: 'en preparación',
  manifestada: 'manifestada',
}

/** Lo que el aviso necesita saber del proceso. Nada económico. */
export interface ProcesoParaAviso {
  id: string
  consecutivo: string
  numero_proceso: string
  entidad_nombre: string
  objeto: string
  estado: EstadoLicitacion
  /** 'YYYY-MM-DD' o `null` si el origen no trae fecha de cierre. */
  cierre_iso: string | null
  /**
   * Dia civil colombiano en que el documento NACIO ('YYYY-MM-DD'), o `null`
   * si el documento no lo trae (los anteriores al censo).
   *
   * Esta aqui por la leccion CATAM al reves: el radar trae procesos CON EL
   * CIERRE YA PASADO, y a esos T0 no les aplica — nadie los dejo vencer.
   * Sin este campo, la primera corrida tras el despliegue le reclamaria a
   * gerencia por cada proceso que el radar detecto tarde, que es ruido con
   * forma de incumplimiento. Ver `nacioVencidaEntreDias`.
   */
  creado_en_iso: string | null
  /** Proyecto de pliego o borrador: su fecha es provisional y no se avisa. */
  sin_recibir_ofertas: boolean
  /**
   * Plazo de manifestación de interés ('YYYY-MM-DD'), o `null` si no se
   * conoce. Desde el 27-dic-2026 el radar lo trae del dato abierto.
   */
  manifestacion_iso?: string | null
  /** La modalidad: solo en menor cuantía hay manifestación que avisar. */
  modalidad?: string
  /** El dato abierto lo da como borrador y nadie lo ha confirmado: se avisa
   *  igual, con esa nota. */
  por_confirmar_en_secop?: boolean
  publicado_en_secop_el?: string | null
}

/** Nombre corto del proceso: el consecutivo si ya se quemó, si no el número. */
export const rotuloProceso = (p: ProcesoParaAviso): string =>
  p.consecutivo !== '' ? p.consecutivo : (p.numero_proceso || p.id)

/** Recorta el objeto para que el aviso quepa en una línea de campana. */
export const objetoCorto = (objeto: string, tope = 120): string => {
  const limpio = (objeto ?? '').replace(/\s+/g, ' ').trim()
  return limpio.length <= tope ? limpio : limpio.slice(0, tope - 1).trimEnd() + '…'
}

export function tituloAviso(nivel: NivelAviso, utiles: number | null, p: ProcesoParaAviso): string {
  const r = rotuloProceso(p)
  if (nivel === 'T0') return `⛔ Cerró sin movimiento · ${r}`
  const n = utiles ?? 0
  if (nivel === 'M3' || nivel === 'M1') {
    return n <= 0
      ? `✋ HOY es el último día para manifestar interés · ${r}`
      : `✋ Manifestar interés: ${n} día${n === 1 ? '' : 's'} hábil${n === 1 ? '' : 'es'} · ${r}`
  }
  if (n <= 0) return `⏳ Cierra HOY · ${r}`
  return `⏳ Cierra en ${n} día${n === 1 ? '' : 's'} hábil${n === 1 ? '' : 'es'} · ${r}`
}

export function mensajeAviso(nivel: NivelAviso, utiles: number | null, p: ProcesoParaAviso): string {
  const estado = ESTADO_LEGIBLE[p.estado] ?? p.estado
  const partes = [
    p.entidad_nombre || 'entidad sin nombre',
    objetoCorto(p.objeto),
  ].filter(Boolean)
  const cabeza = partes.join(' · ')

  if (nivel === 'T0') {
    return `${cabeza} · el plazo cerró el ${p.cierre_iso ?? 'sin fecha'} y el proceso `
      + `sigue en «${estado}»: no se presentó ni se descartó con motivo. `
      + `Queda registrado como cierre sin movimiento. ${DECLARACION_HORA}`
  }
  const n = utiles ?? 0
  if (nivel === 'M3' || nivel === 'M1') {
    const plazoM = n <= 0
      ? `el plazo para manifestar interés vence HOY (${p.manifestacion_iso})`
      : `queda${n === 1 ? '' : 'n'} ${n} día${n === 1 ? '' : 's'} hábil${n === 1 ? '' : 'es'} `
        + `para manifestar interés (hasta el ${p.manifestacion_iso})`
    return `${cabeza} · ${plazoM}. Sin manifestar a tiempo no hay a qué `
      + `presentarse, aunque el cierre sea el ${p.cierre_iso ?? 'sin fecha'}. `
      + `Estado actual: ${estado}. ${DECLARACION_HORA}`
  }
  const plazo = n <= 0
    ? `cierra HOY (${p.cierre_iso})`
    : `cierra el ${p.cierre_iso} · ${n} día${n === 1 ? '' : 's'} hábil${n === 1 ? '' : 'es'} útil${n === 1 ? '' : 'es'}`
  return `${cabeza} · ${plazo}. Estado actual: ${estado}. ${DECLARACION_HORA}`
}

/** La ruta del panel a la que lleva el clic en el aviso. */
export const rutaDeLicitacion = (id: string): string => `/licitaciones/${id}`

// ── 6 · El plan de la corrida ───────────────────────────────────────────────

/** Lo que la proyección guarda de un nivel ya enviado. */
export interface NivelEnviado {
  /** ISO 'YYYY-MM-DD' del día hábil en que salió por última vez. */
  ultimo_dia: string
  /** Cuántas veces salió (T1 se repite; T3 y T0 quedan en 1). */
  veces: number
  /** Roles que se resolvieron la última vez. */
  roles: string[]
  /** UIDs a los que se escribió la última vez. */
  destinatarios: string[]
  /** Ids de los documentos de `notificaciones` escritos la última vez. */
  notificacion_ids: string[]
}

/** Nivel que nunca salió y ya no va a salir, con el motivo escrito. */
export interface NivelOmitido {
  /** Por qué no salió. Hoy solo hay un motivo, y se nombra. */
  motivo: 'superado'
  /** El nivel más urgente que salió en su lugar. */
  superado_por: NivelAviso
  en_dia: string
}

export interface ProyeccionAviso {
  licitacion_id: string
  niveles: Partial<Record<NivelAviso, NivelEnviado>>
  omitidos: Partial<Record<NivelAviso, NivelOmitido>>
  /** Roles pedidos que no tenían usuario activo en la última corrida. */
  destinatarios_faltantes: string[]
  /** `true` si no quedó ningún destinatario: el canal está roto. */
  canal_roto: boolean
  /** La cifra que hoy no existe: el cierre pasó y nadie movió el proceso. */
  cerrado_sin_movimiento: boolean
}

/** Proyección de un proceso que nunca ha generado aviso. */
export const proyeccionVacia = (licitacionId: string): ProyeccionAviso => ({
  licitacion_id: licitacionId,
  niveles: {},
  omitidos: {},
  destinatarios_faltantes: [],
  canal_roto: false,
  cerrado_sin_movimiento: false,
})

/** Por qué un proceso vigilado no generó aviso hoy. Todo motivo se nombra. */
export type MotivoSinAviso =
  | 'no_vigilado'          // salió del conjunto: presentada, o descartada con motivo
  | 'sin_ofertas_aun'      // pliego o borrador: la fecha todavía no es un plazo
  | 'sin_fecha_cierre'     // el origen no trae ninguna fecha
  | 'fecha_invalida'       // hay valor pero no es una fecha
  | 'lejos_del_umbral'     // todavía no cruza T3
  | 'nacio_vencida'        // el cierre ya había pasado cuando se detectó
  | 'ya_enviado'           // T3/T0 son de un disparo; T1 ya salió hoy
  | 'sin_manifestacion'     // no es menor cuantía, o ya manifestó/se descartó
  | 'sin_fecha_manifestacion'  // menor cuantía sin plazo conocido
  | 'manifestacion_vencida'    // el plazo ya pasó: no hay M0 que mandar

export interface PlanAviso {
  licitacion_id: string
  /** Días hábiles útiles hasta el cierre, o `null` si no se pudo calcular. */
  utiles: number | null
  /** `true` si el cierre ya pasó. */
  vencido: boolean
  /** El nivel que corresponde hoy, o `null`. */
  nivel: NivelAviso | null
  /** `true` si hay que escribir aviso HOY. */
  enviar: boolean
  /** Si no se envía, por qué. `null` cuando sí se envía. */
  motivo: MotivoSinAviso | null
  /** Niveles menores que quedan marcados como superados por `nivel`. */
  omitir: NivelAviso[]
  /** Roles a los que va, antes de resolver personas. */
  roles: Rol[]
}

/**
 * EL PLAN DE UN PROCESO, hoy. Decide, no escribe.
 *
 * Idempotencia por nivel:
 *  · **T3** sale UNA vez. Si ya salió, no vuelve.
 *  · **T1** sale CADA DÍA HÁBIL mientras el proceso siga vigilado. Es el
 *    mecanismo real del «no se apaga con visto»: un aviso de un solo disparo
 *    se apaga por inacción, que es justo lo que se quiere impedir. Dos
 *    corridas el mismo día no duplican: la guarda es `ultimo_dia !== hoy`.
 *  · **T0** sale UNA vez, y escribe `cerrado_sin_movimiento`.
 */
export function planearAviso(
  p: ProcesoParaAviso, proyeccion: ProyeccionAviso | null, hoyIso: string,
): PlanAviso {
  const prev = proyeccion ?? proyeccionVacia(p.id)
  const base = {
    licitacion_id: p.id, utiles: null as number | null, vencido: false,
    nivel: null as NivelAviso | null, enviar: false, omitir: [] as NivelAviso[],
    roles: [] as Rol[],
  }

  if (!sigueVigilado(p.estado)) {
    return { ...base, motivo: 'no_vigilado' }
  }
  if (p.sin_recibir_ofertas) {
    return { ...base, motivo: 'sin_ofertas_aun' }
  }
  if (p.cierre_iso === null) {
    return { ...base, motivo: 'sin_fecha_cierre' }
  }
  if (fechaIsoAUtc(p.cierre_iso) === null || fechaIsoAUtc(hoyIso) === null) {
    return { ...base, motivo: 'fecha_invalida' }
  }

  const vencido = p.cierre_iso < hoyIso
  const nacioVencido = nacioVencidaEntreDias(p.cierre_iso, p.creado_en_iso)
  const utiles = vencido ? 0 : (diasHabilesLicitacion(hoyIso, p.cierre_iso) ?? 0)
  const nivel = nivelDeAviso(utiles, vencido, nacioVencido)

  // `utiles` y `vencido` se devuelven igual en los dos casos: el plan no
  // miente sobre el estado del proceso, solo sobre si hay que avisar.
  if (nivel === null) {
    const motivo: MotivoSinAviso = nacioVencido ? 'nacio_vencida' : 'lejos_del_umbral'
    return { ...base, utiles, vencido, motivo }
  }

  const yaSalio = prev.niveles[nivel]
  const repetible = nivel === 'T1'
  const enviar = yaSalio === undefined || (repetible && yaSalio.ultimo_dia !== hoyIso)

  // Los niveles menos urgentes que nunca salieron quedan marcados como
  // superados: el registro dice por qué T3 no salió en vez de callarlo.
  const orden = NIVELES_CIERRE
  const omitir = orden
    .slice(0, orden.indexOf(nivel))
    .filter((n) => prev.niveles[n] === undefined && prev.omitidos[n] === undefined)

  return {
    ...base, utiles, vencido, nivel, enviar, omitir,
    motivo: enviar ? null : 'ya_enviado',
    roles: ROLES_POR_NIVEL[nivel],
  }
}

/**
 * EL PLAN DEL AVISO DE MANIFESTACIÓN, hoy. Decide, no escribe.
 *
 * Eje aparte del cierre, con la MISMA mecánica de idempotencia y sobre la
 * MISMA proyección (está indexada por nivel, así que `M3` y `T3` no se
 * estorban):
 *  · **M3** sale UNA vez.
 *  · **M1** sale CADA DÍA HÁBIL mientras siga faltando manifestar — mismo
 *    argumento que `T1`: un aviso de un disparo se apaga por inacción, que es
 *    justo lo que no puede pasar con el último día para manifestar.
 *
 * Se apaga solo: en cuanto el proceso pasa a `manifestada` (o se descarta, o
 * se presenta) deja de estar en `ESTADOS_CON_MANIFESTACION_PENDIENTE` y no hay
 * nada que recordar ni marca que limpiar.
 *
 * `sin_recibir_ofertas` NO lo frena, a diferencia del cierre. Ahí la razón era
 * que la fecha de un proyecto de pliego es provisional; el plazo de
 * manifestación, en cambio, es el que la entidad publicó para manifestar, y si
 * pasa sin que nadie lo haga el proceso se perdió igual.
 */
export function planearAvisoManifestacion(
  p: ProcesoParaAviso, proyeccion: ProyeccionAviso | null, hoyIso: string,
): PlanAviso {
  const prev = proyeccion ?? proyeccionVacia(p.id)
  const base = {
    licitacion_id: p.id, utiles: null as number | null, vencido: false,
    nivel: null as NivelAviso | null, enviar: false, omitir: [] as NivelAviso[],
    roles: [] as Rol[],
  }
  if (p.modalidad !== 'menor_cuantia'
      || !ESTADOS_CON_MANIFESTACION_PENDIENTE.includes(p.estado)) {
    return { ...base, motivo: 'sin_manifestacion' }
  }
  const fecha = p.manifestacion_iso ?? null
  if (fecha === null) return { ...base, motivo: 'sin_fecha_manifestacion' }
  if (fechaIsoAUtc(fecha) === null || fechaIsoAUtc(hoyIso) === null) {
    return { ...base, motivo: 'fecha_invalida' }
  }

  const vencida = fecha < hoyIso
  const utiles = vencida ? 0 : (diasHabilesLicitacion(hoyIso, fecha) ?? 0)
  const nivel = nivelDeAvisoManifestacion(utiles, vencida)
  if (nivel === null) {
    return {
      ...base, utiles, vencido: vencida,
      motivo: vencida ? 'manifestacion_vencida' : 'lejos_del_umbral',
    }
  }

  const yaSalio = prev.niveles[nivel]
  const repetible = nivel === 'M1'
  const enviar = yaSalio === undefined || (repetible && yaSalio.ultimo_dia !== hoyIso)
  const omitir = NIVELES_MANIFESTACION
    .slice(0, NIVELES_MANIFESTACION.indexOf(nivel))
    .filter((x) => prev.niveles[x] === undefined && prev.omitidos[x] === undefined)

  return {
    ...base, utiles, vencido: vencida, nivel, enviar, omitir,
    motivo: enviar ? null : 'ya_enviado',
    roles: ROLES_POR_NIVEL[nivel],
  }
}

// ── 7 · El documento del aviso ──────────────────────────────────────────────

/**
 * El aviso que se escribe en `notificaciones` — UNO POR DESTINATARIO (la
 * colección está modelada así: `user_id` + `leido`).
 *
 * REUSA LOS CAMPOS QUE YA EXISTEN (`user_id`, `tipo`, `titulo`, `mensaje`,
 * `leido`, `fecha`) y agrega los propios de forma ADITIVA. Verificado contra
 * `neg_sst_app`: el provider filtra `user_id == uid` y los destinatarios son
 * roles de panel (nunca `tecnico`), y `NotificacionModel.fromFirestore` es
 * null-safe campo por campo e ignora los campos extra — un `tipo` desconocido
 * deja `esAprobado`/`esRechazado` en `false`, sin ruta de crash. La app no se
 * toca y no se arriesga.
 */
export const TIPO_AVISO_CIERRE = 'licitacion_cierre'

export interface AvisoCierre {
  user_id: string
  tipo: typeof TIPO_AVISO_CIERRE
  titulo: string
  mensaje: string
  leido: false
  /** Campo nuevo: sin el CUÁNDO no hay métrica de latencia de lectura. */
  leido_en: null
  licitacion_id: string
  nivel: NivelAviso
  dias_habiles_utiles: number | null
  ruta: string
  /** El día hábil de la corrida que lo generó: ancla de la idempotencia. */
  dia_corrida: string
}

const notaSecop = (p: ProcesoParaAviso): string =>
  p.por_confirmar_en_secop ? TEXTO_PUBLICACION.nota_aviso : ''

export function construirAviso(
  uid: string, plan: PlanAviso, p: ProcesoParaAviso, hoyIso: string,
): AvisoCierre {
  const nivel = plan.nivel as NivelAviso
  return {
    user_id: uid,
    tipo: TIPO_AVISO_CIERRE,
    titulo: tituloAviso(nivel, plan.utiles, p),
    mensaje: mensajeAviso(nivel, plan.utiles, p) + notaSecop(p),
    leido: false,
    leido_en: null,
    licitacion_id: p.id,
    nivel,
    dias_habiles_utiles: plan.vencido ? null : plan.utiles,
    ruta: rutaDeLicitacion(p.id),
    dia_corrida: hoyIso,
  }
}

/**
 * Id DETERMINÍSTICO del documento del aviso: `<licitacion>__<nivel>__<dia>__<uid>`.
 *
 * Es lo que hace la escritura idempotente de verdad. Si la corrida se
 * reintenta —o si el scheduler dispara dos veces— el `create` del mismo id
 * vuelve a escribir el MISMO documento en vez de un segundo aviso idéntico. Un
 * aviso duplicado en la campana enseña a ignorar la campana.
 */
export function idAviso(licitacionId: string, nivel: NivelAviso, diaIso: string, uid: string): string {
  const limpio = (s: string) => s.replace(/[^A-Za-z0-9_.-]/g, '_')
  return [limpio(licitacionId), nivel, limpio(diaIso), limpio(uid)].join('__')
}

// ── 8 · La proyección, después de la corrida ────────────────────────────────

/**
 * Siguiente estado de la proyección. IDEMPOTENTE y acumulativa: lo que ya
 * estaba escrito no se borra, y `cerrado_sin_movimiento` solo se enciende.
 */
export function proyeccionSiguiente(
  prev: ProyeccionAviso | null, plan: PlanAviso, dest: Destinatarios,
  notificacionIds: string[], hoyIso: string,
): ProyeccionAviso {
  const base = prev ?? proyeccionVacia(plan.licitacion_id)
  const niveles = { ...base.niveles }
  const omitidos = { ...base.omitidos }

  if (plan.enviar && plan.nivel !== null) {
    const anterior = niveles[plan.nivel]
    niveles[plan.nivel] = {
      ultimo_dia: hoyIso,
      veces: (anterior?.veces ?? 0) + 1,
      roles: dest.roles.slice(),
      destinatarios: dest.uids.slice(),
      notificacion_ids: notificacionIds.slice(),
    }
    for (const n of plan.omitir) {
      omitidos[n] = { motivo: 'superado', superado_por: plan.nivel, en_dia: hoyIso }
    }
  }

  return {
    licitacion_id: plan.licitacion_id,
    niveles,
    omitidos,
    destinatarios_faltantes: plan.enviar ? dest.faltantes.slice() : base.destinatarios_faltantes,
    canal_roto: plan.enviar ? dest.canal_roto : base.canal_roto,
    cerrado_sin_movimiento: base.cerrado_sin_movimiento
      || (plan.enviar && plan.nivel === 'T0'),
  }
}

// ── 9 · El resumen de la corrida — lo que queda por fuera no queda callado ──

export interface ResumenObligacion {
  dia: string
  /** `true` si hoy NO es día hábil: la corrida no envía y lo registra. */
  dia_no_habil: boolean
  vigilados: number
  /** Procesos vigilados SIN fecha de cierre: a estos no se les puede avisar. */
  sin_fecha_cierre: number
  /** Ids de esos procesos, para que el contador sea auditable. */
  sin_fecha_cierre_ids: string[]
  /** Procesos con fecha pero que no es una fecha válida. */
  fecha_invalida: number
  /**
   * Procesos vigilados que NACIERON vencidos: el radar los trajo con el
   * cierre ya pasado. No se les avisa y el numero queda a la vista, porque
   * un silencio sin cifra es indistinguible de un canal roto.
   */
  nacieron_vencidas: number
  avisados: number
  /** Avisos (documentos de `notificaciones`) escritos. */
  notificaciones: number
  /** Niveles que salieron, con cuántos procesos cada uno. */
  por_nivel: Record<NivelAviso, number>
  /** Procesos cuyo cierre pasó sin movimiento en esta corrida (T0). */
  cerrados_sin_movimiento: number
  /** Roles pedidos sin ningún usuario activo, sin repetir. */
  roles_faltantes: string[]
  /** Procesos en los que no quedó ningún destinatario. */
  canal_roto: number
}

export const resumenVacio = (dia: string, diaNoHabil = false): ResumenObligacion => ({
  dia,
  dia_no_habil: diaNoHabil,
  vigilados: 0,
  sin_fecha_cierre: 0,
  sin_fecha_cierre_ids: [],
  fecha_invalida: 0,
  nacieron_vencidas: 0,
  avisados: 0,
  notificaciones: 0,
  por_nivel: { T3: 0, T1: 0, T0: 0, M3: 0, M1: 0 },
  cerrados_sin_movimiento: 0,
  roles_faltantes: [],
  canal_roto: 0,
})

/**
 * La frase de la corrida, DERIVADA del resumen (misma filosofía que
 * `avisoDeCola`): lo que queda por fuera se nombra con su número, no se calla.
 *
 * El contador de procesos sin fecha de cierre es parte del criterio de
 * entrega: *«N procesos vigilados sin fecha de cierre: a estos la obligación
 * no los puede avisar»*.
 */
export function resumenLegibleObligacion(r: ResumenObligacion): string {
  if (r.dia_no_habil) {
    return `obligación: ${r.dia} NO es día hábil en Colombia — no se envió nada. `
      + `${r.vigilados} proceso(s) vigilados quedan para el siguiente día hábil.`
  }
  const partes = [
    `obligación ${r.dia}: ${r.vigilados} vigilado(s)`,
    `${r.avisados} avisado(s) (T3 ${r.por_nivel.T3} · T1 ${r.por_nivel.T1} · T0 ${r.por_nivel.T0}`
      + ` · manifestación M3 ${r.por_nivel.M3} · M1 ${r.por_nivel.M1})`,
    `${r.notificaciones} aviso(s) escrito(s)`,
  ]
  if (r.sin_fecha_cierre > 0) {
    partes.push(
      `${r.sin_fecha_cierre} proceso(s) vigilados SIN fecha de cierre: `
      + 'a estos la obligación no los puede avisar',
    )
  }
  if (r.fecha_invalida > 0) partes.push(`${r.fecha_invalida} con fecha de cierre inválida`)
  if (r.nacieron_vencidas > 0) {
    partes.push(
      `${r.nacieron_vencidas} nació/nacieron VENCIDO(S) — el radar los trajo con el `
      + 'cierre ya pasado: no hay plazo que reclamar',
    )
  }
  if (r.cerrados_sin_movimiento > 0) {
    partes.push(`${r.cerrados_sin_movimiento} cerrado(s) SIN MOVIMIENTO`)
  }
  if (r.roles_faltantes.length > 0) {
    partes.push(`rol(es) sin usuario activo: ${r.roles_faltantes.join(', ')} — se avisó a ${ROL_RESPALDO}`)
  }
  if (r.canal_roto > 0) partes.push(`⛔ ${r.canal_roto} aviso(s) sin NINGÚN destinatario`)
  return partes.join(' · ')
}

// ── 10 · Los dos indicadores de lectura (§7.3), siempre juntos ──────────────

/** Lo que un aviso aporta a los indicadores. Nada más que esto. */
export interface AvisoParaIndicador {
  licitacion_id: string
  nivel: string
  /** ISO del momento de la primera apertura, o `null` si no se ha abierto. */
  leido_en: string | null
  /** ISO del momento en que se envió. */
  fecha: string
}

export interface IndicadoresLectura {
  /** Denominador: avisos enviados (sin contar los de procesos sin fecha). */
  enviados: number
  abiertos: number
  /** Procesos avisados que salieron del conjunto vigilado ANTES del cierre. */
  procesos_avisados: number
  procesos_con_movimiento: number
  /** Mediana de horas hasta la primera apertura, sobre los abiertos. */
  mediana_horas_apertura: number | null
  /** Procesos vigilados sin fecha de cierre: FUERA de las dos tasas. */
  sin_fecha_cierre: number
}

/**
 * LOS DOS INDICADORES VAN JUNTOS, con su denominador al lado — la regla de la
 * casa de `criterios-entrega-licitaciones.md` («presentados y ganados siempre
 * juntos»).
 *
 * Reportar solo *avisos abiertos* premiaría un aviso que se abre y se ignora.
 * Reportar solo *avisos que terminaron en movimiento* no distinguiría «no lo
 * leyó» de «lo leyó y decidió no presentar» — y esas dos cosas se arreglan
 * distinto.
 *
 * Los procesos SIN FECHA DE CIERRE quedan fuera de las dos tasas y contados
 * aparte: no se les pudo avisar, así que no pueden entrar a una tasa de
 * respuesta.
 */
export function indicadoresLectura(
  avisos: readonly AvisoParaIndicador[],
  movimientoAntesDelCierre: ReadonlySet<string>,
  sinFechaCierre: number,
): IndicadoresLectura {
  const procesos = new Set(avisos.map((a) => a.licitacion_id))
  const abiertos = avisos.filter((a) => a.leido_en !== null)
  const horas = abiertos
    .map((a) => (Date.parse(a.leido_en as string) - Date.parse(a.fecha)) / 3_600_000)
    .filter((h) => Number.isFinite(h) && h >= 0)
    .sort((x, y) => x - y)

  const mediana = horas.length === 0 ? null
    : horas.length % 2 === 1 ? horas[(horas.length - 1) / 2]
      : (horas[horas.length / 2 - 1] + horas[horas.length / 2]) / 2

  return {
    enviados: avisos.length,
    abiertos: abiertos.length,
    procesos_avisados: procesos.size,
    procesos_con_movimiento: [...procesos].filter((id) => movimientoAntesDelCierre.has(id)).length,
    mediana_horas_apertura: mediana === null ? null : Math.round(mediana * 10) / 10,
    sin_fecha_cierre: sinFechaCierre,
  }
}

/**
 * CONDICIÓN DE REVISIÓN, con fecha (§7.4): si a las 6 semanas de encendida la
 * obligación la tasa de avisos abiertos está por debajo del 50 %, el problema
 * no es el aviso: es el canal. La respuesta entonces NO es mandar más avisos
 * — es llevarlos a donde el área efectivamente mira.
 */
export const UMBRAL_REVISION_CANAL = 0.5
export const SEMANAS_REVISION_CANAL = 6

/** `null` si todavía no hay con qué juzgar (cero avisos enviados). */
export function tasaAvisosAbiertos(i: IndicadoresLectura): number | null {
  return i.enviados === 0 ? null : i.abiertos / i.enviados
}

// ── 11 · El día civil en Colombia ───────────────────────────────

/**
 * MUDADOS a `calendarioColombia.ts` (7-dic-2026), y re-exportados aquí para
 * no tocar a sus consumidores.
 *
 * El motivo de la mudanza: el radar también necesita el día civil en Bogotá
 * (para no crear documentos de procesos que nacen vencidos), y hacer que el
 * módulo del radar importe el módulo de la obligación por una cuenta de
 * milisegundos habría metido todo el sistema de avisos dentro del bundle de
 * la otra función. El calendario, que ya era hoja del grafo, es el sitio.
 */
export { DESFASE_BOGOTA_MS, isoEnBogota } from './calendarioColombia'

/**
 * ¿Hoy es día hábil para la obligación?
 *
 * El `* * 1-5` del scheduler conoce los fines de semana pero **no conoce los
 * festivos colombianos**. Si hoy es festivo, la corrida NO envía nada y lo
 * registra. Nada se pierde: los umbrales son `<=` y T1 se repite, así que un
 * día saltado se recupera en el siguiente día hábil.
 */
export function esHoyHabil(hoyIso: string): boolean {
  return esDiaHabilLicitacion(hoyIso, festivosEntre(hoyIso, hoyIso))
}

/** Todos los roles que pueden ser destinatarios, sin repetir — para consultar `users` una vez. */
export const ROLES_DESTINATARIOS: Rol[] = [
  ...new Set(NIVELES_AVISO.flatMap((n) => ROLES_POR_NIVEL[n])),
  ROL_RESPALDO,
].filter((r, i, a) => a.indexOf(r) === i)

// ── 12 · La campana cuando el RADAR se queda a mitad ────────────────────────

/**
 * POR QUÉ ESTO VIVE EN LA OBLIGACIÓN Y NO EN EL RADAR.
 *
 * El radar no puede avisar de su propia muerte: su lista blanca de escritura
 * son DOS rutas —el documento de la licitación y su estado— y no incluye
 * `notificaciones`, a propósito (la cuenta tiene `datastore.user`, que es
 * todo-o-nada; el límite vive en el código). Abrirle `notificaciones` al radar
 * para que pueda quejarse sería agrandar justo lo que se acotó.
 *
 * Y hay una razón mejor: **una corrida que se murió no puede contar que se
 * murió.** El aviso tiene que salir de otro proceso. La obligación ya es ese
 * proceso por diseño —existe precisamente para seguir avisando AUNQUE EL RADAR
 * SE HAYA DETENIDO—, ya escribe en la campana, ya resuelve destinatarios por
 * rol y ya tiene cuenta propia.
 *
 * ⚠ LÍMITE QUE HAY QUE SABER: la obligación corre 07:00 **L–V**, y el radar
 * corre todos los días. Una corrida que se muera un sábado se avisa el lunes.
 * El aviso ROJO del Radar sí es inmediato (lo pinta el panel leyendo el mismo
 * documento en vivo); la campana llega el siguiente día hábil. Cerrarlo del
 * todo pide un schedule diario para la obligación — decisión de Giovanny, no
 * mía.
 */
export const TIPO_AVISO_RADAR = 'radar_incompleto'

/** A quién se le avisa que el radar se quedó a mitad. */
export const ROLES_AVISO_RADAR: Rol[] = ['gerencia_general', 'admin']

/** Lo que la obligación necesita saber del estado del radar. */
export interface RadarParaAviso {
  /** `en_curso.iniciada_en` — puesto solo si la corrida no cerró. */
  iniciada_en: string | null
  /** El tramo donde se quedó. */
  tramo: string | null
  /** `ultima_corrida.ejecutada_en`: la última que SÍ llegó al final. */
  ultima_completa: string | null
}

export interface AvisoRadar {
  user_id: string
  tipo: typeof TIPO_AVISO_RADAR
  titulo: string
  mensaje: string
  leido: false
  leido_en: null
  /** El día de la corrida que murió: ancla de la idempotencia. */
  dia_corrida_caida: string
  tramo: string
  ruta: string
  dia_corrida: string
}

/**
 * ¿Hay que tocar la campana? Solo cuando el radar dejó una corrida abierta.
 *
 * Idempotente por el ID del aviso, no por una marca aparte: mientras el radar
 * no cierre una corrida, cada día hábil reescribe EL MISMO documento por día
 * caído y uid. Así el aviso no se duplica, pero tampoco desaparece si nadie
 * lo leyó el primer día.
 */
export function hayQueAvisarDelRadar(r: RadarParaAviso | null): boolean {
  return r !== null && typeof r.iniciada_en === 'string' && r.iniciada_en !== ''
}

export function construirAvisoRadar(
  uid: string, r: RadarParaAviso, hoyIso: string,
): AvisoRadar {
  const dia = diaEnBogota(r.iniciada_en) ?? ''
  const tramo = r.tramo ?? 'desconocido'
  const completa = r.ultima_completa === null
    ? 'no hay registro de ninguna corrida completa'
    : `la última corrida completa fue del ${diaEnBogota(r.ultima_completa)}`
  return {
    user_id: uid,
    tipo: TIPO_AVISO_RADAR,
    // Neutro y verificable: dice lo que pasó, no a quién culpar.
    titulo: `El radar no terminó su corrida del ${dia}`,
    mensaje: `La corrida del radar del ${dia} se detuvo en el tramo «${tramo}» y no `
      + `llegó a registrarse; ${completa}. Lo que alcanzó a escribir quedó escrito y `
      + `la marca no avanzó, así que la siguiente corrida vuelve por la misma ventana. `
      + `Mientras tanto el Radar puede estar mostrando menos procesos de los que hay.`,
    leido: false,
    leido_en: null,
    dia_corrida_caida: dia,
    tramo,
    ruta: '/licitaciones',
    dia_corrida: hoyIso,
  }
}

/** Id determinístico: un aviso por corrida caída y destinatario. */
export function idAvisoRadar(diaCaido: string, uid: string): string {
  const limpio = (s: string) => s.replace(/[^A-Za-z0-9_.-]/g, '_')
  return ['radar', limpio(diaCaido.slice(0, 10)), limpio(uid)].join('__')
}

// ── «Ya se publicó» ───────────────────────────────────────────────────

export const TIPO_AVISO_PUBLICADO = 'licitacion_publicada'
/** Cubre un fin de semana largo: la obligación corre en días hábiles. */
export const DIAS_PARA_AVISAR_PUBLICADO = 5

export function construirAvisoPublicado(uid: string, p: ProcesoParaAviso, hoyIso: string) {
  return {
    user_id: uid,
    tipo: TIPO_AVISO_PUBLICADO,
    titulo: `Ya se publicó: ${rotuloProceso(p)}`,
    mensaje: `${p.entidad_nombre} ya publicó el proceso ${rotuloProceso(p)} en SECOP. `
      + `${objetoCorto(p.objeto)}`,
    leido: false,
    leido_en: null,
    licitacion_id: p.id,
    ruta: rutaDeLicitacion(p.id),
    dia_corrida: hoyIso,
  }
}

/** Uno por proceso y persona: nunca se reescribe (no «desmarca» lo leído). */
export function idAvisoPublicado(licitacionId: string, uid: string): string {
  const limpio = (s: string) => s.replace(/[^A-Za-z0-9_.-]/g, '_')
  return ['publicada', limpio(licitacionId), limpio(uid)].join('__')
}
