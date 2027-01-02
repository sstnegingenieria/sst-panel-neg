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
 *  2. ¿Es la misma de otra palabra? → se cuenta como repetida y no se muestra.
 *  3. ¿Ya está en la bandeja (mismo aviso, o misma entidad y mismo número)? →
 *     `ya_estaba`, esté vivo, vencido, descartado o cancelado. No se duplica.
 *  4. ¿Tiene plazo de ofertas abierto? → si no, `excluido`.
 *  5. ¿La ficha dice que ya se adjudicó o se firmó? → `excluido`.
 *  6. ¿Sin identificador? → `por_verificar`.
 *  7. ¿Qué dice el filtro por objeto? → `excluido` / `por_verificar` / sigue.
 *  8. ¿Entra por presupuesto en SU zona? (la misma regla del radar:
 *     `admisionPorZona`). Sin zona, la duda va hasta el umbral MiPyme.
 *  9. Nace.
 *
 * Nada de esto escribe. Devuelve un PLAN, y la persona lo confirma.
 */

import {
  leerObjeto, traeLaPalabraCompleta, type VeredictoObjeto,
} from './filtroObjeto'
import { claveEntidadReferencia, diaEnPalabras } from './republicados'
import { diaEnBogota, isoEnBogota } from './calendarioColombia'
import { normalizarObjeto } from '../../types/sigp/vocabularioNeg'
import { sinConfirmarEnSecop } from './publicacionSecop'
import { desmintieronAlBuscador } from './confirmacionBuscador'
import type { DatosDePublicacion } from './publicacionSecop'
import {
  ESTADO_LICITACION_LABEL, MOTIVO_DESCARTE_LABEL, esLicitacionActiva,
  type EstadoLicitacion, type MotivoDescarte,
} from '../../types/sigp/licitacion'
import {
  PISO_POR_ZONA_COP, pisoDeZona, admisionPorZona, umbralMipyme, zonaDe,
} from './semaforo'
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
 *  · por debajo del piso MÁS BAJO de todas las zonas → **excluido**: ninguna
 *    zona lo admitiría.
 *  · de ahí hasta el umbral MiPyme → **«Por verificar»**: según dónde sea
 *    entra o no (en el resto del país hace falta superar el umbral).
 *  · por encima del umbral → sigue, lo decide el objeto.
 *
 * Y CON la zona conocida se usa `admisionPorZona`, la misma regla del radar.
 */
const PISOS_DE_ZONA = Object.values(PISO_POR_ZONA_COP).filter(v => v > 0)
export const PISO_MINIMO_COP = Math.min(...PISOS_DE_ZONA)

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

/** Referencia de una selección abreviada de menor cuantía. */
const MENOR_CUANTIA = /SAMC|(^|[^A-Z])SA[- ]?MC([^A-Z]|$)/

/** El motivo, y a la vez la marca con la que la pantalla las reconoce. */
export const PIDE_COTIZACION = 'La entidad pide cotización: aún no es proceso'

/**
 * La entidad está averiguando precios, no contratando todavía. Desde el
 * listado: no publica cuantía y la referencia o el objeto lo dicen («SIP»,
 * «cotización»). «SIP» con cuantía es una dependencia, no una solicitud. Con la
 * ficha leída, manda su «Tipo de proceso».
 */
export function pideCotizacion(
  fila: Pick<FilaValida, 'referencia' | 'objeto' | 'cuantia_cop'>,
  ficha?: Pick<FichaLeida, 'tipo_proceso'>,
): boolean {
  const plano = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
  if (plano(ficha?.tipo_proceso ?? '').includes('SOLICITUD DE INFORMACION')) return true
  if (fila.cuantia_cop !== null) return false
  return /(^|[^A-Z])SIP([^A-Z]|$)|COTIZA/.test(plano(fila.referencia))
    || /SOLICITUD DE (COTIZACION|INFORMACION A (LOS )?PROVEEDORES)/.test(plano(fila.objeto))
}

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
  /** Plazo de presentación de ofertas que muestra el listado; `null` si sale «-». */
  readonly ofertas_iso: string | null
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
   * En `ya_estaba`: el listado trae un plazo de ofertas distinto del que tiene
   * el documento. Es lo único que la puerta actualiza en algo que ya existe.
   */
  readonly fecha_nueva?: { readonly antes: string | null, readonly ahora: string } | null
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
  /** La misma fila hallada por otra palabra: se lee, no se cuenta dos veces. */
  readonly repetidos: number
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
  // El turno del hueco mira un tramo viejo, no «desde entonces hasta hoy».
  if ((lote as { solo_hueco?: unknown }).solo_hueco === true) return null
  if (!Array.isArray(lote.cobertura)) return null
  const fechas = lote.cobertura
    // Las palabras que fueron por un tramo atrasado no dicen «desde cuándo hasta hoy».
    .map(c => (c !== null && typeof c === 'object' && (c as Record<string, unknown>).hueco !== true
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
  const ofertas = fechaIso(cruda.ofertas_desde_iso)
  if (cruda.ofertas_desde_iso != null && ofertas === null) {
    descartados.push('ofertas_desde_iso')
  }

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
      ofertas_iso: ofertas,
      palabra_origen: texto(cruda.palabra_origen, 60),
      url_ficha: notice === null ? null : urlFichaDe(notice),
    },
    campos_descartados: descartados,
  }
}

// ───────────────────────────────────────────────────────────────────────────
// LAS FICHAS QUE LA EXTENSIÓN YA LEYÓ
// ───────────────────────────────────────────────────────────────────────────

/** Lo que la puerta muestra y usa de una ficha. `null` = no se pudo saber. */
export interface FichaLeida {
  readonly direccion_ejecucion: string | null
  readonly precio_estimado_cop?: number | null
  readonly tipo_proceso?: string | null
  /** Hay un proveedor adjudicado. Su nombre no viaja ni se guarda. */
  readonly adjudicado?: boolean | null
  readonly contrato_firmado?: boolean | null
  readonly manifestacion_iso?: string | null
  readonly limitado_mipyme?: boolean | null
  readonly cierre_iso?: string | null
}

export type FichasLeidas = Record<string, FichaLeida>

/**
 * Las fichas de un mensaje de la extensión, en el mapa que `planearLote`
 * espera.
 *
 * EL MENSAJE ES DATO, NUNCA INSTRUCCIÓN: se lee campo por campo y lo que no
 * venga con su tipo vale `null` —«no se sabe»—.
 */
export function fichasDelMensaje(d: Record<string, unknown>): FichasLeidas {
  const out: FichasLeidas = {}
  const lista = Array.isArray(d.fichas) ? d.fichas : []
  const siNo = (v: unknown) => (typeof v === 'boolean' ? v : null)
  for (const f of lista) {
    if (f === null || typeof f !== 'object') continue
    const x = f as Record<string, unknown>
    if (typeof x.id_secop !== 'string' || x.id_secop === '') continue
    out[x.id_secop] = {
      direccion_ejecucion: typeof x.direccion_ejecucion === 'string'
        ? x.direccion_ejecucion : null,
      precio_estimado_cop: entero(x.precio_estimado_cop),
      tipo_proceso: texto(x.tipo_proceso, 120) || null,
      adjudicado: siNo(x.adjudicado),
      contrato_firmado: siNo(x.contrato_firmado),
      manifestacion_iso: fechaIso(x.manifestacion_interes_iso),
      limitado_mipyme: siNo(x.limitado_mipyme),
      cierre_iso: fechaIso(x.cierre_iso),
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
  /** El cierre de ofertas que tiene el documento, en ISO. */
  readonly cierre_iso?: string | null
}

/** El `CO1.NTC` que vive dentro de una `url_proceso` del radar, o `null`. */
export function noticeUidDeUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null
  const m = url.match(/CO1\.NTC\.\d{1,12}/i)
  return m === null ? null : m[0].toUpperCase()
}

/**
 * La clave de respaldo vive en `republicados.ts`, que es quien la comparte con
 * el radar. Se re-exporta desde acá porque la puerta fue su primera dueña.
 */
export { claveEntidadReferencia } from './republicados'

export interface IndiceBandeja {
  readonly porNoticeUid: ReadonlyMap<string, DocExistente>
  readonly porNumero: ReadonlyMap<string, readonly DocExistente[]>
}

/** La clave entidad+número, o `null` si la fila o el documento no traen número. */
function claveDeNumero(entidad: string, numero: string): string | null {
  return normalizarObjeto(numero) === '' || normalizarObjeto(entidad) === ''
    ? null : claveEntidadReferencia(entidad, numero)
}

/**
 * Arma los dos índices de lo que ya está. El primero es el bueno; el segundo
 * cubre los avisos nuevos de un mismo proceso y los documentos sin enlace.
 */
export function indicePorNoticeUid(docs: readonly DocExistente[]): IndiceBandeja {
  const porNoticeUid = new Map<string, DocExistente>()
  const porNumero = new Map<string, DocExistente[]>()
  for (const d of docs) {
    const ntc = noticeUidDeUrl(d.url_proceso)
    // El PRIMERO gana: si dos docs comparten NTC eso ya es un duplicado de la
    // bandeja, y resolverlo no es trabajo de la puerta.
    if (ntc !== null && !porNoticeUid.has(ntc)) porNoticeUid.set(ntc, d)
    const k = claveDeNumero(d.entidad, d.numero_proceso)
    if (k !== null) porNumero.set(k, [...(porNumero.get(k) ?? []), d])
  }
  return { porNoticeUid, porNumero }
}

// ───────────────────────────────────────────────────────────────────────────
// EL PLAN
// ───────────────────────────────────────────────────────────────────────────

const VACIO = { familia: null, es_interventoria: false, ya_estaba_en: null }

/** Desde este largo el listado ya cortó la descripción: la palabra puede estar después. */
const OBJETO_CORTADO = 180

function frase(p: {
  leidos: number, nuevos: number, ya_estaban: number,
  excluidos: number, por_verificar: number, malformadas: number, repetidos: number,
}): string {
  const partes = [
    `${p.nuevos} ${p.nuevos === 1 ? 'nuevo' : 'nuevos'}`,
    `${p.ya_estaban} ya ${p.ya_estaban === 1 ? 'estaba' : 'estaban'}`,
    `${p.excluidos} ${p.excluidos === 1 ? 'excluido' : 'excluidos'}`,
    `${p.por_verificar} por verificar`,
  ]
  // Repetidos y malformadas solo se nombran cuando los hay. Con ellos, las
  // cifras suman lo leído.
  if (p.repetidos > 0) {
    partes.push(`${p.repetidos} ${p.repetidos === 1 ? 'repetido' : 'repetidos'} entre palabras`)
  }
  if (p.malformadas > 0) {
    partes.push(`${p.malformadas} ${p.malformadas === 1 ? 'ilegible' : 'ilegibles'}`)
  }
  return `Leídos ${p.leidos}: ${partes.join(', ')}`
}

const millones = (v: number) => `${v.toLocaleString('es-CO')} COP`
const dia = (iso: string) => diaEnPalabras(iso) ?? iso

/** En qué está el documento que ya existe, dicho para quien revisa. */
function situacionDe(d: DocExistente, hoy: string): { texto: string, vencido: boolean } {
  const cierre = d.cierre_iso ? diaEnBogota(d.cierre_iso) : null
  if (d.estado === 'descartada') {
    const m = d.motivo_descarte ? MOTIVO_DESCARTE_LABEL[d.motivo_descarte] : null
    return { texto: `descartado${m ? ` (${m.toLowerCase()})` : ''}`, vencido: false }
  }
  const estado = (ESTADO_LICITACION_LABEL[d.estado] ?? d.estado).toLowerCase()
  if (!esLicitacionActiva(d.estado)) return { texto: `cerrado: ${estado}`, vencido: false }
  if (cierre !== null && cierre < hoy) {
    return { texto: `vencido (cerraba el ${dia(cierre)}), en ${estado}`, vencido: true }
  }
  return { texto: `en ${estado}`, vencido: false }
}

/** El plazo leído es posterior al guardado, o no había ninguno guardado. */
function seAdelanta(f: { antes: string | null, ahora: string }): boolean {
  return f.antes === null || Date.parse(f.ahora) > Date.parse(f.antes)
}

/** El renglón de algo que ya está: se dice en qué está y si cambió el plazo. */
function yaEstaba(
  fila: FilaValida, docs: readonly DocExistente[], hoy: string,
  campos_descartados: readonly string[],
): Renglon {
  const mismo = (d: DocExistente) =>
    normalizarObjeto(d.objeto ?? '').startsWith(normalizarObjeto(fila.objeto).slice(0, 80))
  const d = docs.find(x => esLicitacionActiva(x.estado) && mismo(x))
    ?? docs.find(x => esLicitacionActiva(x.estado))
    ?? docs[0]
  const s = situacionDe(d, hoy)
  const antes = d.cierre_iso ?? null
  const cambio = fila.ofertas_iso !== null
    && (antes === null || diaEnBogota(antes) !== diaEnBogota(fila.ofertas_iso))
    ? { antes, ahora: fila.ofertas_iso } : null
  const atrasa = cambio !== null && !seAdelanta(cambio)
  const partes = [`ya está en la bandeja: ${s.texto}`]
  if (docs.length > 1) partes.push(`hay ${docs.length} con esa entidad y ese número`)
  if (cambio !== null) {
    partes.push(`SECOP muestra plazo hasta el ${dia(cambio.ahora)}`
      + (antes === null ? '' : ` (antes ${dia(antes)})`)
      + (atrasa ? ': es anterior a la guardada, no se cambia; revísela' : ''))
  }
  if (cambio !== null && !atrasa && (s.vencido || d.estado === 'descartada')) {
    partes.push('vuelve a tener plazo: ábralo y decida si se retoma desde su ficha')
  }
  if (d.objeto && !mismo(d)) partes.push('el objeto no dice lo mismo: revíselo')
  return {
    destino: 'ya_estaba', fila, familia: null, es_interventoria: false,
    motivo: partes.join('. '), ya_estaba_en: d.id, campos_descartados,
    fecha_nueva: cambio,
  }
}

/**
 * Decide qué hacer con cada fila del lote. PURO: no escribe, no lee Firestore,
 * no mira el reloj salvo por lo que se le pase.
 *
 * La misma licitación llega una vez por cada palabra que la encontró — la
 * extensión manda duplicados A PROPÓSITO. Se quitan acá y se cuentan.
 */
export function planearLote(
  lote: LoteCrudo,
  bandeja: IndiceBandeja,
  /** Las fichas YA leídas, por identificador del aviso. */
  fichas: Readonly<FichasLeidas> = {},
  ahora: Date = new Date(),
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

  const hoy = isoEnBogota(ahora)
  const anio = Number(hoy.slice(0, 4))
  const umbral = umbralMipyme(anio).valor
  const renglones: Renglon[] = []
  const vistosEnElLote = new Set<string>()
  let repetidos = 0
  /**
   * Los que vale la pena abrir. Con ocho fichas por turno van primero las
   * dudas de zona, después los que piden manifestar interés (tres días
   * hábiles) y al final el resto; dentro de cada grupo, el que cierra antes.
   * La cuantía no prioriza: los procesos gigantes se comían el cupo.
   */
  const pidenFicha: { id: string, grupo: number, cierra: number, cuantia: number }[] = []
  const pedir = (fila: FilaValida, dudaDeZona: boolean) => {
    if (fila.notice_uid !== null && fichas[fila.notice_uid] === undefined) {
      pidenFicha.push({
        id: fila.notice_uid,
        grupo: dudaDeZona ? 0 : MENOR_CUANTIA.test(fila.referencia.toUpperCase()) ? 1 : 2,
        cierra: fila.ofertas_iso === null ? Number.MAX_SAFE_INTEGER : Date.parse(fila.ofertas_iso),
        cuantia: fila.cuantia_cop ?? 0,
      })
    }
  }

  const abierta = (f: FilaValida | null) =>
    f !== null && f.ofertas_iso !== null && Date.parse(f.ofertas_iso) >= ahora.getTime()
  // Las de plazo abierto primero: si el mismo número llega con y sin plazo,
  // la que se queda es la que todavía recibe ofertas.
  const validadas = crudas
    .map(c => (c === null || typeof c !== 'object' ? null : validarFila(c as FilaCruda)))
    .sort((a, b) => Number(abierta(b?.fila ?? null)) - Number(abierta(a?.fila ?? null)))

  for (const validada of validadas) {
    if (validada === null) {
      renglones.push({
        destino: 'malformada', fila: null, ...VACIO,
        motivo: 'la fila no es un objeto', campos_descartados: [],
      })
      continue
    }
    const { fila, campos_descartados } = validada
    if (fila === null) {
      renglones.push({
        destino: 'malformada', fila: null, ...VACIO,
        motivo: 'la fila no trae ni entidad ni objeto', campos_descartados,
      })
      continue
    }

    // 2. La misma fila hallada por otra palabra.
    const numero = claveDeNumero(fila.entidad, fila.referencia_sin_fase)
    const claves = [fila.notice_uid, numero].filter((c): c is string => c !== null)
    if (claves.some(c => vistosEnElLote.has(c))) { repetidos++; continue }
    claves.forEach(c => vistosEnElLote.add(c))

    // 3. ¿Ya está? Antes de filtrar: lo que existe no se rejuzga.
    const porAviso = fila.notice_uid !== null
      ? bandeja.porNoticeUid.get(fila.notice_uid) : undefined
    const existentes = porAviso !== undefined
      ? [porAviso]
      : numero !== null ? bandeja.porNumero.get(numero) ?? [] : []
    if (existentes.length > 0) {
      renglones.push(yaEstaba(fila, existentes, hoy, campos_descartados))
      continue
    }

    // 4. Sin plazo abierto. La entidad que publica el contrato ya hecho deja
    //    el estado en «Publicado»: lo único que la delata es el plazo.
    if (fila.ofertas_iso === null || Date.parse(fila.ofertas_iso) < ahora.getTime()) {
      renglones.push({
        destino: 'excluido', fila, ...VACIO,
        motivo: 'sin plazo de ofertas abierto'
          + (fila.ofertas_iso === null ? '' : `: cerró el ${dia(fila.ofertas_iso)}`),
        campos_descartados,
      })
      continue
    }

    // 5. La ficha dice que ya hay dueño.
    const ficha = fila.notice_uid !== null ? fichas[fila.notice_uid] : undefined
    if (ficha?.adjudicado === true || ficha?.contrato_firmado === true) {
      renglones.push({
        destino: 'excluido', fila, ...VACIO,
        motivo: ficha.contrato_firmado === true
          ? 'la ficha muestra el contrato ya firmado'
          : 'la ficha muestra que ya se adjudicó',
        campos_descartados,
      })
      continue
    }

    // 6. Sin identificador no se puede saber si es nuevo.
    if (fila.notice_uid === null) {
      renglones.push({
        destino: 'por_verificar', fila, ...VACIO,
        motivo: 'la fila llegó sin identificador del aviso: no se puede saber '
          + 'si ya estaba',
        campos_descartados,
      })
      continue
    }

    // 7. El filtro por objeto, el mismo del radar.
    const completa = traeLaPalabraCompleta(fila.objeto, fila.palabra_origen)
    if (!completa && fila.objeto.length < OBJETO_CORTADO) {
      renglones.push({
        destino: 'excluido', fila, ...VACIO,
        motivo: `la trajo «${fila.palabra_origen}», pero el objeto no tiene esa palabra completa`,
        campos_descartados,
      })
      continue
    }
    const l = leerObjeto(fila.objeto, { delBuscador: true, entidad: fila.entidad })
    const destinoObjeto: Record<VeredictoObjeto, DestinoFila> = {
      adentro: 'nace', fuera_por_objeto: 'excluido', por_verificar: 'por_verificar',
    }
    const cotiza = pideCotizacion(fila, ficha)
    if (l.veredicto === 'fuera_por_objeto' || (l.veredicto !== 'adentro' && !cotiza)) {
      renglones.push({
        destino: destinoObjeto[l.veredicto], fila, familia: l.familia,
        es_interventoria: l.es_interventoria, motivo: l.motivo,
        ya_estaba_en: null, campos_descartados,
      })
      continue
    }

    // 8. El presupuesto, con la zona del lugar del trabajo.
    const direccion = ficha?.direccion_ejecucion ?? null
    const zona = zonaDelProceso({
      objeto: fila.objeto, entidad: fila.entidad, direccion_ejecucion: direccion,
    })
    const comun = {
      fila, familia: null, es_interventoria: l.es_interventoria,
      ya_estaba_en: null, campos_descartados, departamento: zona.departamento,
    }
    const deDonde = { objeto: 'el objeto', entidad: 'el nombre de la entidad', ficha: 'la ficha' }
    const cuantia = fila.cuantia_cop
    // La dirección de la ficha suele ser la sede de la entidad: sugiere el
    // departamento en la fila, pero no decide ni excluye sola.
    const dep = zona.origen !== 'ficha' ? zona.departamento : null

    if (cotiza) {
      const fuera = dep !== null
        && admisionPorZona({ departamento: dep, presupuesto: 0, anio }).zona === 'fuera'
      renglones.push({
        ...comun, destino: fuera ? 'excluido' : 'por_verificar',
        motivo: fuera ? `${dep}: fuera del territorio` : PIDE_COTIZACION,
      })
      continue
    }

    if (dep !== null) {
      const adm = admisionPorZona({ departamento: dep, presupuesto: cuantia ?? 0, anio })
      const leido = `, leído en ${deDonde[zona.origen ?? 'entidad']}`
      if (adm.zona === 'fuera') {
        renglones.push({
          ...comun, destino: 'excluido', motivo: `${dep}: fuera del territorio${leido}`,
        })
        continue
      }
      if (cuantia !== null && !adm.entra) {
        renglones.push({
          ...comun, destino: 'excluido',
          motivo: `${millones(cuantia)} en ${dep} (${ETIQUETA_ZONA[zonaDe(dep)]}): no supera `
            + `el umbral MiPyme de ${millones(umbral)}${leido}`,
        })
        continue
      }
      if (cuantia !== null && adm.motivo === 'bajo_el_piso_de_zona') {
        renglones.push({
          ...comun, destino: 'excluido',
          motivo: `${millones(cuantia)}: por debajo del piso de ${millones(pisoDeZona(dep))} `
            + `de ${dep} (${ETIQUETA_ZONA[zonaDe(dep)]})${leido}`,
        })
        continue
      }
      if (cuantia === null && adm.zona === 'resto') {
        pedir(fila, true)
        renglones.push({
          ...comun, destino: 'por_verificar',
          motivo: `${dep} (resto del país): hace falta superar ${millones(umbral)} y el `
            + 'listado no trae la cuantía',
        })
        continue
      }
    } else if (cuantia !== null && cuantia < PISO_MINIMO_COP) {
      renglones.push({
        ...comun, destino: 'excluido',
        motivo: `bajo el piso de presupuesto de cualquier zona: ${millones(cuantia)}`,
      })
      continue
    } else if (cuantia !== null && cuantia <= umbral) {
      pedir(fila, true)
      const porque = zona.departamento !== null
        ? `La ficha da una dirección en ${zona.departamento} («${texto(direccion, 120)}»), `
          + 'que suele ser la sede de la entidad: confirme dónde es el trabajo'
        : zona.ambiguo
          ? 'El texto nombra un lugar que está en varios departamentos'
          : 'No se pudo saber el departamento'
      renglones.push({
        ...comun, destino: 'por_verificar',
        motivo: `${millones(cuantia)}: hasta ${millones(umbral)} la zona decide si entra. ${porque}.`,
      })
      continue
    }

    // La palabra corta no apareció, pero la descripción está cortada.
    if (!completa) {
      renglones.push({
        ...comun, destino: 'por_verificar',
        motivo: `la trajo «${fila.palabra_origen}» y la palabra completa no está en lo que `
          + 'muestra el listado: hay que abrir la ficha',
      })
      continue
    }

    pedir(fila, false)
    renglones.push({
      destino: 'nace', fila, familia: l.familia,
      es_interventoria: l.es_interventoria, motivo: null,
      ya_estaba_en: null, campos_descartados, departamento: zona.departamento,
    })
  }

  const cuenta = (d: DestinoFila) => renglones.filter(r => r.destino === d).length
  const p = {
    leidos: crudas.length,
    nuevos: cuenta('nace'),
    ya_estaban: cuenta('ya_estaba'),
    repetidos,
    excluidos: cuenta('excluido'),
    por_verificar: cuenta('por_verificar'),
    malformadas: cuenta('malformada'),
  }
  return {
    turno_id, ...p, renglones,
    // Primero las dudas de zona; con lo que sobre del cupo, los nuevos, para
    // saber si ya tienen dueño.
    fichas_sugeridas: pidenFicha
      .sort((a, b) => a.grupo - b.grupo || a.cierra - b.cierra || a.cuantia - b.cuantia)
      .slice(0, Math.max(0, MAX_FICHAS_TURNO - Object.keys(fichas).length))
      .map(p => p.id),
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
    turno_id, leidos: 0, nuevos: 0, ya_estaban: 0, repetidos: 0, excluidos: 0,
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

/**
 * Los documentos cuyo plazo se corre, uno por documento. Solo hacia adelante:
 * una fecha anterior a la guardada se muestra y la decide una persona.
 */
export function fechasPorActualizar(plan: PlanLote): { id: string, ahora: string }[] {
  const salida = new Map<string, string>()
  for (const r of plan.renglones) {
    if (r.ya_estaba_en !== null && r.fecha_nueva && seAdelanta(r.fecha_nueva)) {
      salida.set(r.ya_estaba_en, r.fecha_nueva.ahora)
    }
  }
  return [...salida].map(([id, ahora]) => ({ id, ahora }))
}
