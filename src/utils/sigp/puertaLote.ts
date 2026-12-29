/**
 * LA PUERTA DE ENTRADA — qué hace el panel con un lote que viene de afuera
 * =======================================================================
 *
 * La extensión lee el buscador público de SECOP y entrega lo leído. No filtra,
 * no quita duplicados, no decide y no escribe en ninguna base. **El panel
 * valida y escribe.** Este módulo es la mitad que valida y decide; es PURO —
 * cero Firestore, cero React — para que cada regla se pueda probar sin red y
 * sin navegador.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * EL LOTE NO ES CONFIABLE, Y NO POR DESCONFIAR DE KAREN
 * ──────────────────────────────────────────────────────────────────────────
 *
 * El lote llega por `window.postMessage` en la pestaña del panel. Cualquier
 * script del mismo origen puede emitir ese mensaje, y su contenido viene de
 * una página externa que nadie controla. Entonces:
 *
 *  · Cada campo se valida por TIPO y por FORMA. Un `cuantia_cop` que llega
 *    como texto, un `id_secop` con otra forma, una `publicacion_iso` que no es
 *    una fecha: se descartan uno por uno, contados, sin tumbar el lote entero.
 *  · Los textos son TEXTO PLANO. Nunca HTML, nunca instrucción. Este módulo no
 *    los interpreta y la pantalla no los inyecta.
 *  · El `url_ficha` que venga NO se guarda: se RECONSTRUYE desde el dominio
 *    oficial a partir del `id_secop` validado. Es la misma regla que el diseño
 *    del correo (§3.6 de `docs/ingesta-correo-secop.md`) y por el mismo
 *    motivo: un enlace recibido es un enlace de otro.
 *  · Hay un TOPE de filas. Un lote absurdamente grande se rechaza entero en
 *    vez de escribirse a medias.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * LOS DOS IDENTIFICADORES, Y POR QUÉ NO SE PUEDEN CRUZAR SOLOS
 * ──────────────────────────────────────────────────────────────────────────
 *
 * El radar nace del conjunto abierto, donde el identificador es
 * `id_del_proceso` = **`CO1.REQ.<n>`**. El botón solo ve **`CO1.NTC.<n>`**, que
 * es otro número, sin relación aritmética con el primero (medido el
 * 27-dic-2026: `CO1.REQ.11537614` ↔ `CO1.NTC.11389527`). Así que un documento
 * nacido del botón NO puede reusar el doc id del radar, y al revés tampoco.
 *
 * El puente existe igual, pero por otro lado: el radar **sí guarda
 * `url_proceso`**, y esa URL lleva el `noticeUID=CO1.NTC.<n>` adentro. O sea
 * que del lado del panel se puede saber si un proceso del botón YA está en la
 * bandeja — extrayendo el NTC de las URLs que el radar guardó. Eso es lo que
 * hace `indicePorNoticeUid`.
 *
 * Lo que este puente NO resuelve es la dirección contraria: que el RADAR, al
 * correr mañana, reconozca un documento nacido del botón y lo adopte en vez de
 * duplicarlo. Para eso haría falta tocar `functions-radar` (una identidad
 * adicional por `notice_uid` antes de crear), y eso se reporta antes de
 * hacerlo. Mientras no exista, el duplicado vive a lo sumo medio día y la
 * puerta lo muestra como «Por verificar» con los dos a la vista, que es lo que
 * la instrucción manda hacer con las dudas.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * EL ORDEN DE LAS DECISIONES
 * ──────────────────────────────────────────────────────────────────────────
 *
 * Por fila, y en este orden, porque cada paso cuesta más que el anterior:
 *
 *  1. ¿La fila es válida? → si no, `malformada`, contada y fuera.
 *  2. ¿Ya está en la bandeja? → `ya_estaba`. Se mira ANTES de filtrar: lo que
 *     ya existe no se vuelve a juzgar («no recalcules documentos existentes»).
 *  3. ¿Sin identificador? → `por_verificar`. Sin `CO1.NTC` no hay forma de
 *     saber si es nuevo, y crear a ciegas es crear un duplicado.
 *  4. ¿Qué dice el filtro por objeto? → `excluido` / `por_verificar` / sigue.
 *  5. ¿Está bajo el piso de presupuesto DE SU ZONA? Con la zona conocida se
 *     aplica su piso; sin zona, `excluido` solo si no lo admitiría ninguna, y
 *     `por_verificar` en la franja que depende de cuál sea. Después del
 *     objeto porque una cuantía ausente NO excluye y el objeto sí decide
 *     solo.
 *  6. Nace.
 *
 * Nada de esto escribe. Devuelve un PLAN, y la persona lo confirma.
 */

import { leerObjeto, type VeredictoObjeto } from './filtroObjeto'
import {
  claveEntidadReferencia, indiceRepublicacion, resolverRepublicacion,
  type IndiceRepublicacion,
} from './republicados'
import { sinConfirmarEnSecop } from './publicacionSecop'
import { desmintieronAlBuscador } from './confirmacionBuscador'
import type { DatosDePublicacion } from './publicacionSecop'
import type {
  AvisoRepublicacion, EstadoLicitacion, MotivoDescarte,
} from '../../types/sigp/licitacion'
import { PISO_POR_ZONA_COP, pisoDeZona, bajoElPisoDeZona, zonaDe } from './semaforo'
import { zonaDelProceso } from './zonaTexto'

/**
 * ── EL PISO QUE LA PUERTA PUEDE APLICAR, Y POR QUÉ NO ES EL DEL RADAR ──
 *
 * Desde A0 (27-dic-2026) el piso de presupuesto depende de la ZONA: $20M en
 * Bogotá/Cundinamarca/Boyacá, $80M en Antioquia y el Caribe, y en el resto
 * del país manda el umbral MiPyme. El radar lo aplica con el
 * `departamento_entidad` del dato abierto.
 *
 * **El buscador público no publica el departamento.** Su tabla trae entidad,
 * referencia, objeto, fase, publicación, ofertas, cuantía y estado — y nada
 * más (verificado contra el parser de la extensión).
 *
 * ── DE DÓNDE SALE LA ZONA (D del 27-dic-2026) ───────────────────────────
 * Del texto, en este orden: la DIRECCIÓN DE EJECUCIÓN de la ficha pública
 * cuando alguien ya la leyó, y si no, el MUNICIPIO en el nombre de la
 * entidad — siempre que ese municipio exista en un solo departamento y el
 * nombre TERMINE en él. Lo resuelve `zonaTexto.ts`, que explica por qué es
 * tan estricto; el resumen es que un piso equivocado descarta en silencio.
 *
 * Esto NO contradice la advertencia vieja de este bloque («el nombre de quien
 * contrata no dice dónde», escrita por el proceso que salió marcado como «de
 * cómputo» porque la entidad se llama *Computadores para Educar*): esa era
 * sobre deducir EL OBJETO del nombre de la entidad, que sigue prohibido. El
 * municipio de una alcaldía sí dice dónde está la alcaldía, y cuando no se
 * puede saber, la respuesta sigue siendo «Por verificar».
 *
 * Sin zona, la puerta aplica lo único que puede afirmar sin el dato:
 *
 *  · por debajo del piso MÁS BAJO de todas las zonas → **excluido**. Ahí no
 *    hay duda posible: ninguna zona lo admitiría.
 *  · entre ese piso y el MÁS ALTO → **«Por verificar»**, no excluido. Sin el
 *    departamento no se sabe si vale $30M en Cundinamarca (entra) o $30M en
 *    Antioquia (no nace). Es el mismo principio que la adopción inversa: ante
 *    la duda no se decide solo, decide la persona — que además está mirando
 *    el plan y sí ve de qué entidad se trata.
 *  · por encima del más alto → sigue, lo decide el objeto.
 *
 * Los dos números SALEN de `PISO_POR_ZONA_COP`: si mañana una zona cambia su
 * piso, la banda de duda se mueve sola. Fijarlos acá a mano sería tener dos
 * fuentes para una sola decisión.
 *
 * Y CON la zona conocida no se usa ninguno de los dos: se usa `pisoDeZona`,
 * el mismo del radar. Dos caminos para una misma pregunta serían dos
 * criterios, y el día que uno cambie nadie se entera de que el otro no.
 */
const PISOS_DE_ZONA = Object.values(PISO_POR_ZONA_COP).filter(v => v > 0)
export const PISO_MINIMO_COP = Math.min(...PISOS_DE_ZONA)
export const PISO_MAXIMO_COP = Math.max(...PISOS_DE_ZONA)

/**
 * Tope de filas de un lote. Más que esto no es un turno: es un error.
 * Un turno normal llega a 250 (10 palabras de 25 filas, con repetidos), más lo
 * que la persona agregue a mano.
 */
export const MAX_FILAS_LOTE = 500

/**
 * Cuántas fichas pide la puerta como mucho. Es el tope del CONTRATO de la
 * extensión (8 por turno): pedir más sería pedir lo que no se va a leer, y la
 * extensión las descarta en silencio.
 */
export const MAX_FICHAS_TURNO = 8

/**
 * ── EL INTERRUPTOR DE LA FICHA ─────────────────────────────────────────────
 *
 * El lector de fichas de la extensión NUNCA se ha comparado contra una ficha
 * real: su propio contrato lo dice. Mientras eso siga así, la dirección de
 * ejecución sirve para SABER, no para DESCARTAR — un campo leído mal en la
 * página equivocada excluiría un proceso real sin que nadie se entere.
 *
 * Con el interruptor en `false`: si la zona viene SOLO de la ficha y el
 * proceso quedaría excluido por su piso, va a «Por verificar» con lo leído a
 * la vista, para que quien revisa compare la dirección con la realidad. Si la
 * zona viene del nombre de la entidad (medido: 100 % de acierto del piso sobre
 * 1.438 entidades reales), el piso se aplica igual que siempre. Y una ficha
 * que ADMITE —por encima del piso— nunca estuvo en duda: ahí el proceso nace.
 *
 * Se pone en `true` cuando Giovanny y el relevo hayan comparado al menos 5
 * fichas reales contra la página en la prueba en pantalla. Un solo sitio para
 * cambiarlo, y nada más que cambiar.
 */
export const LA_FICHA_DECIDE_EL_PISO = false

/**
 * ── EL OTRO INTERRUPTOR: ¿YA ESTÁ DESPLEGADO EL RADAR QUE ADOPTA? ──────────
 *
 * La puerta crea documentos con un identificador propio (`pub_CO1.NTC.…`) que
 * el radar no conoce: él identifica por `CO1.REQ`. Para que no haya dos
 * documentos del mismo proceso, el radar aprendió a RECONOCER lo que creó la
 * puerta antes de crear —la adopción inversa— y ese cambio todavía no está
 * en producción.
 *
 * Confirmar un turno antes del despliegue dejaría documentos que la corrida
 * de mañana volvería a crear: duplicados, justo lo que Giovanny fijó que no
 * puede pasar. Por eso el botón de confirmar queda bloqueado, con el motivo
 * escrito en pantalla, y no por una decisión de quien lo mira.
 *
 * Se pone en `true` el día que el radar con adopción quede desplegado.
 */
export const EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO = false

/** Cómo se llama cada zona en pantalla, para explicar un piso sin un mapa. */
const ETIQUETA_ZONA: Readonly<Record<string, string>> = {
  principal: 'zona principal',
  ampliada: 'zona ampliada',
  viaje: 'zona con viaje',
  resto: 'resto del país',
  fuera: 'fuera del territorio',
}

/** El dominio oficial. El `url_ficha` se reconstruye, nunca se copia. */
const BASE_FICHA =
  'https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index'

/** Forma del identificador del aviso en el buscador público. */
const FORMA_NOTICE_UID = /^CO1\.NTC\.\d{1,12}$/

/**
 * Una fila tal como la entrega la extensión. TODO opcional y de tipo
 * desconocido a propósito: así está escrito lo que de verdad llega, y la
 * validación es la que decide qué se puede usar.
 */
export type FilaCruda = Record<string, unknown>

export interface LoteCrudo {
  readonly turno_id?: unknown
  readonly procesos?: unknown
  readonly ok?: unknown
  readonly motivo?: unknown
  readonly palabras_usadas?: unknown
  readonly avisos?: unknown
  /** La página respondió bien y no había nada nuevo. No es una falla. */
  readonly sin_novedades?: unknown
  /** Hasta dónde quedó cubierta cada palabra del turno. */
  readonly cobertura?: unknown
}

/** Lo que una fila es, después de validarla. Todo ya del tipo correcto. */
export interface FilaValida {
  readonly notice_uid: string | null
  readonly referencia: string
  readonly referencia_sin_fase: string
  readonly entidad: string
  readonly objeto: string
  readonly fase: string
  readonly estado: string
  readonly publicacion_iso: string | null
  readonly cuantia_cop: number | null
  readonly palabra_origen: string
  /** Reconstruido desde el dominio oficial. `null` sin identificador. */
  readonly url_ficha: string | null
}

export type DestinoFila =
  | 'nace'
  | 'ya_estaba'
  | 'excluido'
  | 'por_verificar'
  | 'malformada'

export interface Renglon {
  readonly destino: DestinoFila
  readonly fila: FilaValida | null
  /** Frase legible. Siempre presente salvo en `nace`. */
  readonly motivo: string | null
  /** Clave de la familia ajena, cuando el objeto decidió. */
  readonly familia: string | null
  readonly es_interventoria: boolean
  /** Doc id del documento que ya estaba, cuando `ya_estaba`. */
  readonly ya_estaba_en: string | null
  /** Campos que la validación tuvo que descartar, para poder auditarla. */
  readonly campos_descartados: readonly string[]
  /**
   * El departamento que se pudo leer del texto (D del 27-dic-2026), o `null`
   * cuando no se supo. Es DERIVADO y solo informativo: lo que decide es el
   * piso que ya se aplicó. Se incluye para que la pantalla pueda decir «se
   * tomó de la entidad» y alguien lo pueda desmentir.
   */
  readonly departamento?: string | null
  /**
   * El cartel de republicado, cuando esta fila repite un número que ya está.
   * Viaja con el renglón para que la pantalla lo muestre ANTES de confirmar y
   * para que se escriba en el documento que nazca. Ausente = nació limpio.
   */
  readonly republicacion?: AvisoRepublicacion | null
}

export interface PlanLote {
  readonly turno_id: string
  /**
   * Los identificadores a los que conviene gastarles una ficha, EN ORDEN.
   *
   * La extensión lee como máximo 8 fichas por turno y el panel decide
   * cuáles. La instrucción fijó la prioridad: primero los que quedaron en
   * «Por verificar» PORQUE NO SE SUPO LA ZONA y su cuantía cae en la franja
   * donde la zona decide ($20 a $80 millones). Son exactamente los casos
   * donde una ficha convierte una duda en una decisión; gastarla en otra
   * cosa es gastarla en algo que ya estaba resuelto.
   *
   * Van de mayor a menor cuantía: si no alcanzan las 8, que se resuelvan
   * primero los que más plata mueven.
   */
  readonly fichas_sugeridas: readonly string[]
  readonly leidos: number
  readonly nuevos: number
  readonly ya_estaban: number
  readonly excluidos: number
  readonly por_verificar: number
  readonly malformadas: number
  readonly renglones: readonly Renglon[]
  /** El lote completo se rechazó. Nada que confirmar. */
  readonly rechazado: boolean
  readonly motivo_rechazo: string | null
  /** La frase de la pantalla, ya armada: una sola fuente. */
  readonly resumen: string
  /**
   * ── TURNO TRANQUILO ≠ TURNO ROTO (27-dic-2026) ──────────────────────────
   *
   * Un turno en cero se mostraba en ámbar con una frase que confesaba no
   * saber: «puede ser que no haya nada nuevo, o que el buscador haya
   * cambiado». Vivir con esa duda dos veces por día es no tener aviso: si
   * todo se ve igual, un buscador roto pasa por un sábado tranquilo.
   *
   * La extensión ya distingue las dos cosas. `sin_novedades` es true solo
   * cuando la página RESPONDIÓ y dijo que no hay resultados — gris, nada que
   * mirar. `falla` trae el motivo cuando algo salió mal, y
   * `estructura_cambiada` es el que pinta rojo: no se reconoció la página y
   * no se siguió a ciegas.
   *
   * Un cero sin ninguna de las dos señales (una extensión vieja, un lote
   * recortado) conserva el ámbar de antes: decir «no sé» es correcto cuando
   * de verdad no se sabe.
   */
  readonly sin_novedades: boolean
  /** Motivo de falla del turno, tal como lo mandó la extensión. */
  readonly falla: string | null
  /** La fecha más atrás que este turno alcanzó a cubrir, de su cobertura. */
  readonly cubierto_desde_iso: string | null
}

/**
 * La fecha más ANTIGUA que el turno cubrió, leída de la cobertura por palabra.
 *
 * Es la que se le dice a la persona en «Sin procesos nuevos desde …»: la más
 * atrás es la única honesta, porque es desde donde se miró TODO. Decir la más
 * reciente insinuaría que de ahí para atrás ya se revisó, y para las palabras
 * rotativas eso no es cierto.
 */
export function desdeDelLote(lote: LoteCrudo): string | null {
  if (!Array.isArray(lote.cobertura)) return null
  const fechas = lote.cobertura
    .map(c => (c !== null && typeof c === 'object'
      ? (c as Record<string, unknown>).desde_iso : null))
    .filter((d): d is string => typeof d === 'string' && d !== '')
    .sort()
  return fechas[0] ?? null
}

// ───────────────────────────────────────────────────────────────────────────
// VALIDACIÓN
// ───────────────────────────────────────────────────────────────────────────

/** Texto plano acotado, o `''`. Recorta y colapsa espacios; nunca interpreta. */
function texto(v: unknown, max: number): string {
  if (typeof v !== 'string') return ''
  return v.replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Entero no negativo, o `null`. Un número que llega como texto NO se acepta. */
function entero(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null
  return Math.round(v)
}

/** Fecha ISO verificable, o `null`. No basta con que parezca una fecha. */
function fechaIso(v: unknown): string | null {
  if (typeof v !== 'string' || v === '') return null
  const t = Date.parse(v)
  if (Number.isNaN(t)) return null
  return new Date(t).toISOString()
}

/** El identificador, solo si tiene la forma exacta del buscador público. */
export function noticeUidValido(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toUpperCase()
  return FORMA_NOTICE_UID.test(s) ? s : null
}

/** La URL de la ficha, ARMADA aquí. El enlace que venga en el lote se ignora. */
export function urlFichaDe(noticeUid: string): string {
  return `${BASE_FICHA}?noticeUID=${encodeURIComponent(noticeUid)}`
    + '&isFromPublicArea=True'
}

/**
 * Valida una fila. Devuelve la fila utilizable y la lista de campos que hubo
 * que descartar — esa lista es la que permite auditar la validación en vez de
 * confiar en ella.
 *
 * Una fila es INUTILIZABLE solo si no trae entidad ni objeto: sin eso no hay
 * nada que mostrarle a una persona. Todo lo demás degrada a `null`.
 */
export function validarFila(cruda: FilaCruda): {
  fila: FilaValida | null
  campos_descartados: string[]
} {
  const descartados: string[] = []
  const notice = noticeUidValido(cruda.id_secop)
  if (cruda.id_secop != null && notice === null) descartados.push('id_secop')

  const publicacion = fechaIso(cruda.publicacion_iso)
  if (cruda.publicacion_iso != null && publicacion === null) {
    descartados.push('publicacion_iso')
  }
  const cuantia = entero(cruda.cuantia_cop)
  if (cruda.cuantia_cop != null && cuantia === null) descartados.push('cuantia_cop')

  const entidad = texto(cruda.entidad, 300)
  const objeto = texto(cruda.descripcion, 2000)
  if (entidad === '' && objeto === '') {
    return { fila: null, campos_descartados: [...descartados, 'entidad', 'descripcion'] }
  }

  const referencia = texto(cruda.referencia, 200)
  return {
    fila: {
      notice_uid: notice,
      referencia,
      // Si la extensión no mandó la versión sin fase, se usa la referencia tal
      // cual: es peor no tener con qué comparar que comparar de más.
      referencia_sin_fase: texto(cruda.referencia_sin_fase, 200) || referencia,
      entidad,
      objeto,
      fase: texto(cruda.fase, 120),
      estado: texto(cruda.estado, 60),
      publicacion_iso: publicacion,
      // Una cuantía de 0 es «no se sabe», no «vale cero»: el buscador imprime
      // '-' y 0 indistintamente, así que 0 degrada a null y NO excluye.
      cuantia_cop: cuantia === 0 ? null : cuantia,
      palabra_origen: texto(cruda.palabra_origen, 60),
      url_ficha: notice === null ? null : urlFichaDe(notice),
    },
    campos_descartados: descartados,
  }
}

// ───────────────────────────────────────────────────────────────────────────
// LAS FICHAS QUE LA EXTENSIÓN YA LEYÓ
// ───────────────────────────────────────────────────────────────────────────

/** Lo único que la puerta usa de una ficha, por ahora: dónde se ejecuta. */
export type FichasLeidas = Record<string, { direccion_ejecucion?: string | null }>

/**
 * Las fichas de un mensaje de la extensión, en el mapa que `planearLote`
 * espera.
 *
 * EL MENSAJE ES DATO, NUNCA INSTRUCCIÓN: se lee campo por campo y lo que no
 * venga como texto se descarta en silencio. Un `id_secop` que no sea string no
 * indexa nada, y una dirección que no sea texto vale `null` —«no se sabe»—, que
 * es justo lo que hace que el piso no se aplique.
 */
export function fichasDelMensaje(d: Record<string, unknown>): FichasLeidas {
  const out: FichasLeidas = {}
  const lista = Array.isArray(d.fichas) ? d.fichas : []
  for (const f of lista) {
    if (f === null || typeof f !== 'object') continue
    const x = f as Record<string, unknown>
    if (typeof x.id_secop !== 'string' || x.id_secop === '') continue
    out[x.id_secop] = {
      direccion_ejecucion: typeof x.direccion_ejecucion === 'string'
        ? x.direccion_ejecucion : null,
    }
  }
  return out
}

// ───────────────────────────────────────────────────────────────────────────
// DUPLICADOS
// ───────────────────────────────────────────────────────────────────────────

/**
 * Lo que la puerta necesita saber de un documento que ya está en la bandeja.
 *
 * `objeto` y `estado` entraron con la regla de republicados (27-dic-2026): sin
 * ellos no se puede distinguir «el mismo proceso sigue vivo» de «la entidad lo
 * volvió a publicar porque el anterior se descartó», que es justo lo que
 * decide si nace o no.
 */
export interface DocExistente {
  readonly id: string
  readonly numero_proceso: string
  readonly entidad: string
  readonly url_proceso: string | null
  readonly objeto: string | null
  readonly estado: EstadoLicitacion
  readonly motivo_descarte?: MotivoDescarte | null
  /** Cuándo salió de juego, en ISO. Solo para la frase del aviso. */
  readonly salio_el?: string | null
}

/** El `CO1.NTC` que vive dentro de una `url_proceso` del radar, o `null`. */
export function noticeUidDeUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null
  const m = url.match(/CO1\.NTC\.\d{1,12}/i)
  return m === null ? null : m[0].toUpperCase()
}

/**
 * La clave de respaldo vive ahora en `republicados.ts`, que es quien la usa
 * para decidir. Se re-exporta desde acá porque la puerta fue su primera dueña
 * y el resto del repositorio la importa de este archivo.
 */
export { claveEntidadReferencia } from './republicados'

export interface IndiceBandeja {
  readonly porNoticeUid: ReadonlyMap<string, string>
  /** Por entidad+número, con el documento entero: lo usa la regla de republicados. */
  readonly republicacion: IndiceRepublicacion
}

/**
 * Arma los dos índices de lo que ya está. El primero es el bueno; el segundo
 * existe porque los documentos del radar anteriores a que se guardara
 * `url_proceso` no tienen de dónde sacar el NTC.
 */
export function indicePorNoticeUid(docs: readonly DocExistente[]): IndiceBandeja {
  const porNoticeUid = new Map<string, string>()
  for (const d of docs) {
    const ntc = noticeUidDeUrl(d.url_proceso)
    // El PRIMERO gana: si dos docs comparten NTC eso ya es un duplicado de la
    // bandeja, y resolverlo no es trabajo de la puerta.
    if (ntc !== null && !porNoticeUid.has(ntc)) porNoticeUid.set(ntc, d.id)
  }
  return { porNoticeUid, republicacion: indiceRepublicacion(docs) }
}

// ───────────────────────────────────────────────────────────────────────────
// EL PLAN
// ───────────────────────────────────────────────────────────────────────────

const VACIO = { familia: null, es_interventoria: false, ya_estaba_en: null }

function frase(p: {
  leidos: number, nuevos: number, ya_estaban: number,
  excluidos: number, por_verificar: number, malformadas: number,
}): string {
  const partes = [
    `${p.nuevos} ${p.nuevos === 1 ? 'nuevo' : 'nuevos'}`,
    `${p.ya_estaban} ya ${p.ya_estaban === 1 ? 'estaba' : 'estaban'}`,
    `${p.excluidos} ${p.excluidos === 1 ? 'excluido' : 'excluidos'}`,
    `${p.por_verificar} por verificar`,
  ]
  // Las malformadas solo se nombran cuando las hay: en un turno sano la frase
  // no tiene por qué cargar un cero que no le dice nada a nadie.
  if (p.malformadas > 0) {
    partes.push(`${p.malformadas} ${p.malformadas === 1 ? 'ilegible' : 'ilegibles'}`)
  }
  return `Leídos ${p.leidos}: ${partes.join(', ')}`
}

/**
 * Decide qué hacer con cada fila del lote. PURO: no escribe, no lee Firestore,
 * no mira el reloj salvo por lo que se le pase.
 *
 * `duplicadosDelLote` existe porque la misma licitación llega una vez por cada
 * palabra que la encontró — la extensión manda duplicados A PROPÓSITO, y
 * deduplicarlos es trabajo de acá. El primero nace; los demás no son «ya
 * estaban» (eso es de la bandeja) sino la misma fila otra vez, y se cuentan
 * aparte para no inflar ninguna cifra.
 */
export function planearLote(
  lote: LoteCrudo,
  bandeja: IndiceBandeja,
  /**
   * Las fichas YA leídas, por identificador del aviso. Su dirección de
   * ejecución es la primera fuente de la zona. Vacío mientras nadie haya
   * pedido ninguna, que es el caso normal del primer turno.
   */
  fichas: Readonly<Record<string, { direccion_ejecucion?: string | null }>> = {},
): PlanLote {
  const turno_id = texto(lote.turno_id, 80) || '(sin turno)'
  const crudas = Array.isArray(lote.procesos) ? lote.procesos : null

  if (crudas === null) {
    return rechazo(turno_id, 'el lote no trae una lista de procesos')
  }
  if (crudas.length > MAX_FILAS_LOTE) {
    return rechazo(turno_id,
      `el lote trae ${crudas.length} filas y el tope es ${MAX_FILAS_LOTE}: `
      + 'no se escribe nada')
  }

  const renglones: Renglon[] = []
  const vistosEnElLote = new Set<string>()
  /** `[notice_uid, cuantía]` de los que una ficha convertiría en decisión. */
  const pidenFicha: [string, number][] = []

  for (const cruda of crudas) {
    if (cruda === null || typeof cruda !== 'object') {
      renglones.push({
        destino: 'malformada', fila: null, ...VACIO,
        motivo: 'la fila no es un objeto', campos_descartados: [],
      })
      continue
    }
    const { fila, campos_descartados } = validarFila(cruda as FilaCruda)
    if (fila === null) {
      renglones.push({
        destino: 'malformada', fila: null, ...VACIO,
        motivo: 'la fila no trae ni entidad ni objeto', campos_descartados,
      })
      continue
    }

    // Duplicado DENTRO del lote: la misma licitación hallada por dos palabras.
    const claveLote = fila.notice_uid
      ?? claveEntidadReferencia(fila.entidad, fila.referencia_sin_fase)
    if (vistosEnElLote.has(claveLote)) continue
    vistosEnElLote.add(claveLote)

    // 2. ¿Ya está en la bandeja? Antes de filtrar: lo que existe no se rejuzga.
    if (fila.notice_uid !== null) {
      const id = bandeja.porNoticeUid.get(fila.notice_uid)
      if (id !== undefined) {
        renglones.push({
          destino: 'ya_estaba', fila, familia: null, es_interventoria: false,
          motivo: 'ya está en la bandeja', ya_estaba_en: id, campos_descartados,
        })
        continue
      }
    }
    // 2.b REPUBLICADOS: la misma entidad, el mismo número. Qué se hace con eso
    //     lo decide `resolverRepublicacion` —la misma regla que el radar—, y
    //     depende de si el anterior sigue vivo. Ver `republicados.ts`.
    const rep = resolverRepublicacion(bandeja.republicacion, {
      entidad: fila.entidad,
      numero_proceso: fila.referencia_sin_fase,
      objeto: fila.objeto,
    })
    if (rep.decision === 'actualiza') {
      // El mismo proceso sigue vivo. La puerta no toca documentos que ya
      // existen —solo crea—, así que acá se queda en «ya estaba»: lo que la
      // regla pide (que no nazca un duplicado) se cumple igual.
      //
      // LOS DUPLICADOS VIEJOS LOS SEÑALA EL RADAR, no esta puerta. La regla es
      // la misma; quien la ESCRIBE no: el radar pasa por la colección dos veces
      // al día y la mantiene, mientras que la puerta solo crea lo que la
      // persona confirmó. Que un lote del buscador modifique de paso un
      // documento que nadie nombró es justo lo que no se quiere. Acá se dice en
      // el renglón, que es lo que la persona ve antes de confirmar.
      renglones.push({
        destino: 'ya_estaba', fila, familia: null, es_interventoria: false,
        motivo: rep.duplicados.length === 0
          ? 'coincide por entidad y número de proceso: el mismo proceso sigue '
            + 'vivo en la bandeja'
          : `coincide por entidad y número de proceso, y hay ${rep.duplicados.length + 1} `
            + 'con el mismo objeto en la bandeja: el radar señalará los repetidos',
        ya_estaba_en: rep.doc_id, campos_descartados,
      })
      continue
    }
    if (rep.decision === 'por_verificar') {
      // Varios candidatos que no dicen lo mismo: no se crea ni se toca nada.
      renglones.push({
        destino: 'por_verificar', fila, ...VACIO,
        motivo: rep.motivo, campos_descartados,
      })
      continue
    }
    const republicacion: AvisoRepublicacion | null = rep.decision === 'crea'
      ? null
      : { de: rep.doc_id, clase: rep.decision, texto: rep.aviso }

    // 3. Sin identificador no se puede saber si es nuevo.
    if (fila.notice_uid === null) {
      renglones.push({
        destino: 'por_verificar', fila, ...VACIO,
        motivo: 'la fila llegó sin identificador del aviso: no se puede saber '
          + 'si ya estaba',
        campos_descartados,
      })
      continue
    }

    // 4. El filtro por objeto, el mismo del radar.
    const l = leerObjeto(fila.objeto)
    const destinoObjeto: Record<VeredictoObjeto, DestinoFila> = {
      adentro: 'nace', fuera_por_objeto: 'excluido', por_verificar: 'por_verificar',
    }
    if (l.veredicto !== 'adentro') {
      renglones.push({
        destino: destinoObjeto[l.veredicto], fila, familia: l.familia,
        es_interventoria: l.es_interventoria, motivo: l.motivo,
        ya_estaba_en: null, campos_descartados, republicacion,
      })
      continue
    }

    // 5. El piso de presupuesto. Una cuantía ausente NO excluye.
    //    Ver el bloque del piso arriba: la zona sale del texto (la dirección
    //    de ejecución de la ficha, o el municipio en el nombre de la
    //    entidad). Con zona se aplica SU piso, el mismo del radar; sin zona,
    //    la puerta solo afirma lo que vale en TODAS las zonas y la franja
    //    intermedia va a «Por verificar» en vez de decidirse sola.
    const direccion = fila.notice_uid !== null
      ? fichas[fila.notice_uid]?.direccion_ejecucion ?? null
      : null
    const zona = zonaDelProceso({
      direccion_ejecucion: direccion,
      entidad: fila.entidad,
    })
    const comun = {
      fila, familia: null, es_interventoria: l.es_interventoria,
      ya_estaba_en: null, campos_descartados, departamento: zona.departamento,
      republicacion,
    }

    if (fila.cuantia_cop !== null && zona.departamento !== null) {
      if (bajoElPisoDeZona(zona.departamento, fila.cuantia_cop)) {
        const piso = `${fila.cuantia_cop.toLocaleString('es-CO')} COP: por debajo `
          + `del piso de ${pisoDeZona(zona.departamento).toLocaleString('es-CO')} `
          + `de ${zona.departamento} (${ETIQUETA_ZONA[zonaDe(zona.departamento)]})`
        // Ver `LA_FICHA_DECIDE_EL_PISO`: mientras el lector de fichas no esté
        // comprobado, una zona leída SOLO en la ficha no descarta sola.
        if (zona.origen === 'ficha' && !LA_FICHA_DECIDE_EL_PISO) {
          renglones.push({
            ...comun, destino: 'por_verificar',
            motivo: `${piso}. El departamento salió de la dirección que trae la `
              + `ficha —«${texto(direccion, 120)}»— y ese lector todavía no se `
              + 'ha comparado contra una ficha real: confírmelo antes de descartar.',
          })
          continue
        }
        renglones.push({
          ...comun, destino: 'excluido',
          motivo: `${piso}, leído `
            + `${zona.origen === 'ficha' ? 'en la ficha' : 'del nombre de la entidad'}`,
        })
        continue
      }
      // Zona conocida y por encima de su piso: ya no hay nada que verificar.
    } else if (fila.cuantia_cop !== null && fila.cuantia_cop < PISO_MINIMO_COP) {
      renglones.push({
        ...comun, destino: 'excluido',
        motivo: 'bajo el piso de presupuesto de cualquier zona: '
          + `${fila.cuantia_cop.toLocaleString('es-CO')} COP`,
      })
      continue
    } else if (fila.cuantia_cop !== null && fila.cuantia_cop < PISO_MAXIMO_COP) {
      if (fila.notice_uid !== null) pidenFicha.push([fila.notice_uid, fila.cuantia_cop])
      renglones.push({
        ...comun, destino: 'por_verificar',
        motivo: `${fila.cuantia_cop.toLocaleString('es-CO')} COP: entra en `
          + 'Bogotá, Cundinamarca o Boyacá, pero no en Antioquia ni el Caribe. '
          + (zona.ambiguo
            ? 'El texto nombra un lugar que está en varios departamentos'
            : 'No se pudo saber el departamento')
          + ' — lo resuelve la ficha o quien revisa.',
      })
      continue
    }

    renglones.push({
      destino: 'nace', fila, familia: l.familia,
      es_interventoria: l.es_interventoria, motivo: null,
      ya_estaba_en: null, campos_descartados, departamento: zona.departamento,
      republicacion,
    })
  }

  const cuenta = (d: DestinoFila) => renglones.filter(r => r.destino === d).length
  const p = {
    leidos: crudas.length,
    nuevos: cuenta('nace'),
    ya_estaban: cuenta('ya_estaba'),
    excluidos: cuenta('excluido'),
    por_verificar: cuenta('por_verificar'),
    malformadas: cuenta('malformada'),
  }
  return {
    turno_id, ...p, renglones,
    fichas_sugeridas: pidenFicha
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_FICHAS_TURNO)
      .map(([id]) => id),
    rechazado: false, motivo_rechazo: null,
    resumen: frase(p),
    // Solo es «sin novedades» si además no llegó NINGUNA fila: un lote con
    // filas y la bandera puesta sería una contradicción, y acá gana el dato.
    sin_novedades: lote.sin_novedades === true && crudas.length === 0,
    falla: texto(lote.motivo, 80) || null,
    cubierto_desde_iso: desdeDelLote(lote),
  }
}

function rechazo(turno_id: string, motivo: string): PlanLote {
  return {
    turno_id, leidos: 0, nuevos: 0, ya_estaban: 0, excluidos: 0,
    por_verificar: 0, malformadas: 0, renglones: [], fichas_sugeridas: [],
    rechazado: true, motivo_rechazo: motivo,
    resumen: `No se recibió nada: ${motivo}`,
    sin_novedades: false, falla: null, cubierto_desde_iso: null,
  }
}

// ── Lo que ya estaba «por confirmar» ──────────────────────────────────

export interface ConfirmadoPorElBuscador {
  readonly id: string
  readonly numero_proceso: string
  readonly url_ficha: string
}

/**
 * La única excepción a «la puerta no toca lo que ya existe»: el buscador solo
 * muestra lo publicado, así que un renglón que empareja con un proceso en duda
 * la resuelve y trae el enlace que faltaba.
 */
export function confirmadosPorElLote(
  plan: PlanLote,
  docs: ReadonlyArray<DatosDePublicacion & {
    id: string; numero_proceso: string; buscador_desmentido?: string | null
  }>,
): ConfirmadoPorElBuscador[] {
  if (plan.rechazado) return []
  const porId = new Map(docs.map(d => [d.id, d]))
  const salida = new Map<string, ConfirmadoPorElBuscador>()
  for (const r of plan.renglones) {
    if (r.destino !== 'ya_estaba' || r.ya_estaba_en === null || !r.fila?.url_ficha) continue
    const d = porId.get(r.ya_estaba_en)
    if (!d || !sinConfirmarEnSecop(d) || desmintieronAlBuscador(d)) continue
    salida.set(d.id, { id: d.id, numero_proceso: d.numero_proceso, url_ficha: r.fila.url_ficha })
  }
  return [...salida.values()]
}
