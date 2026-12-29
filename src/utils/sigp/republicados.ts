/**
 * REPUBLICADOS — un proceso que la entidad vuelve a publicar no nace dos veces.
 *
 * ── EL HECHO QUE LO MOTIVA ─────────────────────────────────────────────────
 * Medido el 27-dic-2026 sobre los 489 documentos del Radar nacidos del radar:
 * **8 claves entidad+número están repetidas, y 7 de esos pares tienen el número
 * IDÉNTICO** (Tunjuelito, Chía, Planeación Distrital, DADEP, Cogua, Cajicá,
 * Tausa e Ituango). En 7 de los 8 uno quedó `descartada` y el otro `detectada`:
 * son RE-PUBLICACIONES de la entidad, el mismo proceso con un aviso nuevo.
 *
 * ¿Por qué entraron dos veces? Porque el cruce de adopción del radar mira
 * SOLO los documentos sin `id_secop` —los que el radar no pudo haber creado—,
 * así que el radar nunca se cruzaba consigo mismo. Este módulo cierra eso.
 *
 * ── LA REGLA (decisión de Giovanny, 27-dic-2026) ───────────────────────────
 * No puede haber duplicados. Antes de crear, se mira si esa entidad ya tiene
 * ese número con el mismo objeto:
 *
 *  · **El anterior sigue vivo** → NO se crea otro. Se actualiza el que hay con
 *    el identificador y las fechas de la publicación nueva, y se conserva todo
 *    lo que escribió una persona.
 *  · **El anterior está descartado o cerrado** → se crea el nuevo, con un
 *    aviso enlazado al anterior. Queda uno solo vivo en el Radar y no se pierde
 *    la oportunidad: en 7 de los 8 pares el viejo estaba descartado y el nuevo
 *    es el que de verdad está en juego.
 *  · **Mismo número y objeto distinto, o duda** → se crea y se marca «Posible
 *    duplicado de X». Nadie decide por la persona cuando no está claro.
 *
 * El botón del buscador usa la misma regla: una sola puerta, un solo criterio.
 *
 * ── POR QUÉ EL OBJETO SE COMPARA EXACTO ────────────────────────────────────
 * En los 8 pares reales el objeto normalizado es IDÉNTICO (medido: Jaccard
 * 1,00 en los 8). Con ese dato no hace falta un umbral de parecido que haya que
 * calibrar y defender: igualdad exacta sobre el texto normalizado, y lo que no
 * sea igual cae en «duda», que es donde debe caer.
 */
import { normalizarObjeto } from '../../types/sigp/vocabularioNeg'
import { diaEnBogota } from './calendarioColombia'
import {
  ESTADO_LICITACION_LABEL, MOTIVO_DESCARTE_LABEL, esLicitacionActiva,
  type EstadoLicitacion, type MotivoDescarte,
} from '../../types/sigp/licitacion'

/**
 * Clave de respaldo: entidad normalizada + número de proceso sin el sufijo de
 * fase. En la puerta se usa SOLO cuando el `notice_uid` no alcanza, y nunca
 * para decidir sola; acá es la clave del cruce de republicados.
 *
 * ⚠ LA PUNTUACIÓN DEL NÚMERO NO ES IDENTIDAD. En el Radar vivo hay dos
 * documentos de la misma entidad y el mismo objeto cuyos números son
 * `C_O.IP_001_2026` y `C_O.IP_001_2026.`: un punto final de más. La clave los
 * junta porque `normalizarObjeto` convierte toda puntuación en espacio y
 * recorta los extremos, así que `X`, `X.` y `X ` dan la MISMA clave. El
 * `.replace` de abajo es redundante a propósito: deja la propiedad escrita
 * donde se lee la clave, en vez de depender de un detalle de otra función.
 */
export function claveEntidadReferencia(entidad: string, referencia: string): string {
  const numero = normalizarObjeto(referencia).replace(/[^A-Z0-9ÑÜ]+$/, '')
  return `${normalizarObjeto(entidad)}|${numero}`
}

/** Lo que la regla necesita saber de un documento que ya está. */
export interface DocParaRepublicacion {
  readonly id: string
  readonly entidad: string
  readonly numero_proceso: string
  readonly objeto: string | null
  readonly estado: EstadoLicitacion
  readonly motivo_descarte?: MotivoDescarte | null
  /** Cuándo lo sacó una persona, en ISO (`AAAA-MM-DD…`). Solo para la frase. */
  readonly salio_el?: string | null
}

/** La publicación nueva que el radar o el botón está a punto de crear. */
export interface PublicacionNueva {
  readonly entidad: string
  readonly numero_proceso: string
  readonly objeto: string | null
}

export type Republicacion =
  /** No hay nada parecido: nace como siempre. */
  | { readonly decision: 'crea'; readonly candidatos: readonly string[] }
  /** El mismo proceso sigue vivo: se refresca ese y no nace otro. */
  | {
      readonly decision: 'actualiza'
      readonly doc_id: string
      /**
       * Los OTROS candidatos del mismo proceso, cuando hay más de uno. Son
       * duplicados viejos de la bandeja: se señalan, no se fusionan ni se
       * borran. Vacío en el caso normal, que es un solo candidato.
       */
      readonly duplicados: readonly string[]
      readonly candidatos: readonly string[]
    }
  /** El anterior ya salió de juego: nace el nuevo, enlazado al viejo. */
  | {
      readonly decision: 'republicado'
      readonly doc_id: string
      readonly aviso: string
      readonly candidatos: readonly string[]
    }
  /** Mismo número y objeto distinto, con UN solo candidato: nace marcado. */
  | {
      readonly decision: 'posible_duplicado'
      readonly doc_id: string
      readonly aviso: string
      readonly candidatos: readonly string[]
    }
  /**
   * Varios candidatos y el objeto NO es el mismo en todos: no se decide sola.
   * Ni crea ni actualiza — con más de un candidato y textos distintos no hay
   * forma de afirmar cuál de ellos es este proceso, y elegir mal fusiona dos
   * licitaciones, que es irreversible.
   */
  | {
      readonly decision: 'por_verificar'
      readonly motivo: string
      readonly candidatos: readonly string[]
    }

export type IndiceRepublicacion = ReadonlyMap<string, readonly DocParaRepublicacion[]>

/** Índice por entidad+número de lo que ya está. */
export function indiceRepublicacion(
  docs: readonly DocParaRepublicacion[],
): IndiceRepublicacion {
  const m = new Map<string, DocParaRepublicacion[]>()
  for (const d of docs) {
    const k = claveEntidadReferencia(d.entidad, d.numero_proceso)
    const previos = m.get(k)
    if (previos) previos.push(d)
    else m.set(k, [d])
  }
  return m
}

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre',
]

/**
 * «12 de diciembre de 2026» a partir de un ISO. Sin fecha utilizable devuelve
 * `null` y la frase se arma sin ella: un «el undefined» en la pantalla es peor
 * que no decir cuándo.
 */
export function diaEnPalabras(iso: string | null | undefined): string | null {
  if (typeof iso !== 'string') return null
  // Con hora es un INSTANTE: su día es el de Bogotá (a las 7 p. m. en UTC ya es mañana).
  const dia = iso.length > 10 ? (diaEnBogota(iso) ?? iso) : iso
  const m = dia.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m === null) return null
  const mes = MESES[Number(m[2]) - 1]
  if (mes === undefined) return null
  return `${Number(m[3])} de ${mes} de ${m[1]}`
}

/** El objeto de los dos es el mismo texto, ya normalizado. */
function mismoObjeto(a: string | null, b: string | null): boolean {
  const x = normalizarObjeto(a ?? '')
  const y = normalizarObjeto(b ?? '')
  return x !== '' && x === y
}

/**
 * Todos los candidatos dicen el mismo objeto que la publicación nueva — y por
 * lo tanto entre ellos también. Es la condición para poder decidir cuando hay
 * más de uno: si uno solo difiere, no se sabe cuál de ellos es este proceso.
 */
function todosDicenLoMismo(
  candidatos: readonly DocParaRepublicacion[], objeto: string | null,
): boolean {
  return candidatos.every(c => mismoObjeto(c.objeto, objeto))
}

function avisoDelAnterior(d: DocParaRepublicacion): string {
  const cuando = diaEnPalabras(d.salio_el)
  const fecha = cuando === null ? '' : ` el ${cuando}`
  if (d.estado === 'descartada') {
    const motivo = d.motivo_descarte === null || d.motivo_descarte === undefined
      ? null : MOTIVO_DESCARTE_LABEL[d.motivo_descarte]
    const porque = motivo === null ? '' : ` por ${motivo.toLowerCase()}`
    return `Republicado. El anterior se descartó${fecha}${porque}`
  }
  const estado = ESTADO_LICITACION_LABEL[d.estado] ?? d.estado
  return `Republicado. El anterior quedó en ${estado.toLowerCase()}${fecha}`
}

/**
 * La decisión, sin escribir nada. Quien llama es el que crea, actualiza o
 * marca — acá solo se razona.
 */
export function resolverRepublicacion(
  indice: IndiceRepublicacion,
  nueva: PublicacionNueva,
): Republicacion {
  const candidatos = indice.get(
    claveEntidadReferencia(nueva.entidad, nueva.numero_proceso)) ?? []
  const ids = candidatos.map(c => c.id)
  if (candidatos.length === 0) return { decision: 'crea', candidatos: ids }

  // ── MÁS DE UN CANDIDATO: el objeto tiene que ser idéntico en TODOS ─────────
  // Refrescar uno de dos se acepta solo cuando los dos dicen lo mismo; ahí es
  // seguro que son el mismo proceso y que el segundo es un duplicado viejo de
  // la bandeja. Si los textos difieren, decidir sería adivinar cuál de ellos es
  // este, así que lo mira una persona.
  if (candidatos.length > 1 && !todosDicenLoMismo(candidatos, nueva.objeto)) {
    return {
      decision: 'por_verificar',
      motivo: `hay ${candidatos.length} con esa entidad y ese número, y el objeto `
        + 'no es el mismo en todos: hay que mirar cuál es',
      candidatos: ids,
    }
  }

  const iguales = candidatos.filter(c => mismoObjeto(c.objeto, nueva.objeto))
  if (iguales.length > 0) {
    // Hay al menos uno que ES este proceso. Si alguno sigue vivo, el proceso ya
    // está en juego y no nace nada: «no puede haber duplicados» es una regla
    // dura. Cuando empatan dos vivos se refresca uno y el otro queda SEÑALADO
    // como posible duplicado — ni se fusiona ni se borra.
    const vivo = iguales.find(c => esLicitacionActiva(c.estado))
    if (vivo !== undefined) {
      return {
        decision: 'actualiza',
        doc_id: vivo.id,
        duplicados: iguales.filter(c => c.id !== vivo.id).map(c => c.id),
        candidatos: ids,
      }
    }
    // Todos salieron de juego: la entidad lo volvió a publicar y esta vez sí
    // nace, con el cartel que dice de dónde viene.
    const anterior = iguales[0]
    return {
      decision: 'republicado',
      doc_id: anterior.id,
      aviso: avisoDelAnterior(anterior),
      candidatos: ids,
    }
  }

  // Ninguno tiene el mismo objeto: la entidad reusó el número para otra cosa, o
  // el texto cambió lo bastante como para no poder afirmarlo. Nace, pero
  // marcado: perder un proceso vivo es peor que tener dos en la bandeja con un
  // cartel que lo dice.
  const primero = candidatos[0]
  return {
    decision: 'posible_duplicado',
    doc_id: primero.id,
    aviso: `Posible duplicado de ${primero.numero_proceso}`,
    candidatos: ids,
  }
}
