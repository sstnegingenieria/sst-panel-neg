/**
 * NACER POR LA PUERTA — de un renglón confirmado a un documento
 * =============================================================
 *
 * Separado de `puertaLote.ts` porque son dos trabajos distintos: aquél DECIDE
 * (y es lo que la pantalla muestra antes de preguntar), éste CONSTRUYE (y es lo
 * que se escribe después de que la persona dijo que sí). Mezclarlos haría
 * imposible mostrar un plan sin construir documentos que a lo mejor nadie
 * quiere.
 *
 * Sigue siendo PURO: devuelve el objeto, no lo escribe. Quien escribe es la
 * pantalla, con la sesión de la persona, dentro de una transacción.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * LO QUE EL BOTÓN NO PUEDE SABER, Y POR QUÉ ESO NO ES UN PROBLEMA
 * ──────────────────────────────────────────────────────────────────────────
 *
 * El buscador público muestra diez columnas; el radar lee ochenta campos del
 * conjunto abierto. Así que un proceso nacido por la puerta llega sin
 * categoría UNSPSC, sin NIT, sin departamento, sin lotes y con solo dos fechas
 * del cronograma: la publicación y el plazo de ofertas. Todo eso nace en su centinela de «no se sabe» —
 * `null` o `''`, el MISMO que usa el radar, nunca uno nuevo: dos centinelas
 * para el mismo vacío es el defecto que este módulo tiene prohibido repetir.
 *
 * Y no es un problema porque el radar pasa al otro día: cuando el conjunto
 * abierto publique el proceso, la corrida lo refresca y lo completa. La puerta
 * existe para los dos o tres días en que SECOP ya lo publicó y el dato abierto
 * todavía no, que es justo cuando se pierde el plazo.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * LA MODALIDAD: NO SE ADIVINA
 * ──────────────────────────────────────────────────────────────────────────
 *
 * El buscador tiene el filtro de modalidad, pero es de selección ÚNICA: usarlo
 * multiplicaría las búsquedas por cuatro y rompería el límite de volumen que
 * los términos de SECOP imponen. Entonces el lote no la trae, y acá NO se
 * deduce del texto de la fase: «Presentación de oferta» le pasa a las cuatro.
 *
 * Se nace en `minima_cuantia`, que es la modalidad del 70 % de lo que el radar
 * ve, y el semáforo levanta `REQUIERE_LECTURA` para que nadie la dé por
 * cierta. Adivinarla sería peor que no saberla: una menor cuantía tratada como
 * mínima pierde la manifestación de interés, que es el plazo que mata.
 */

import { Timestamp } from 'firebase/firestore'
import type { Licitacion } from '../../types/sigp/licitacion'
import { calcularSemaforo } from './semaforo'
import type { Renglon, PlanLote } from './puertaLote'

/** Quién nace y con qué duda. */
export interface Nacimiento {
  readonly renglon: Renglon
  /**
   * La persona lo admitió aunque el filtro no supo decidirlo. Solo tiene
   * sentido en un renglón `por_verificar`.
   */
  readonly admitido_con_duda: boolean
  /** Entra solo, sin revisión del turno. */
  readonly automatico?: boolean
  /** El precio de la ficha; se usa solo si el listado no trae cuantía. */
  readonly precio_ficha?: number | null
  /** La fecha de manifestación de la ficha. Nace marcada por confirmar. */
  readonly manifestacion_ficha?: string | null
}

/**
 * ¿Se escribe la fecha de manifestación que el buscador lee en la ficha?
 * Apagado hasta haber comparado cinco fichas contra SECOP: una fecha errada
 * saca el proceso del Radar.
 */
export const LA_FECHA_DE_LA_FICHA_SE_ESCRIBE = false

export const LEIDA_POR_EL_BUSCADOR = 'leída por el buscador: confirma en SECOP'

/**
 * Construye el documento. Tipado CONTRA `Licitacion` a propósito: `setDoc`
 * acepta cualquier objeto, y sin esta anotación el compilador no compara lo
 * que la puerta escribe con lo que la colección exige — que es exactamente
 * como el camino del radar perdió un campo sin que nada se quejara.
 */
export function construirLicitacionDePuerta(
  n: Nacimiento,
  plan: Pick<PlanLote, 'turno_id' | 'leidos'>,
  uid: string,
  ahora: Timestamp = Timestamp.now(),
): Licitacion {
  const f = n.renglon.fila
  if (f === null) {
    throw new Error('construirLicitacionDePuerta: el renglón no tiene fila válida')
  }
  // La fila sin identificador NO nace: la puerta la manda a verificar antes de
  // llegar acá. Si llegó, alguien saltó un paso.
  if (f.notice_uid === null) {
    throw new Error('construirLicitacionDePuerta: sin identificador del aviso')
  }

  const porVerificar = n.automatico === true && n.renglon.destino === 'por_verificar'
  const leida = n.manifestacion_ficha ? new Date(n.manifestacion_ficha) : null
  const manifestacion = leida !== null && !Number.isNaN(leida.getTime())
    ? Timestamp.fromDate(leida)
    : null

  // REQUIERE_LECTURA cuando la persona admitió una duda, o siempre por la
  // modalidad que no se pudo leer. Es el motivo que ya existe para «hay que
  // mirar esto»: inventar un estado nuevo cuando el semáforo ya sabe decirlo
  // sería una segunda forma de decir lo mismo.
  const s = calcularSemaforo({
    modalidad: 'minima_cuantia',
    tiene_sorteo: false,
    limitacion_mipyme: false,
    departamento: '',
    requiere_lectura: true,
    manifestacion_sin_confirmar: false,
  })

  return {
    consecutivo: '',
    // La regla de creación exige que no esté vacío. `referencia_sin_fase`
    // siempre trae algo —la validación la rellena desde `referencia`— y el
    // identificador del aviso es el último respaldo.
    numero_proceso: f.referencia_sin_fase || f.referencia || f.notice_uid,
    // El `id_secop` del modelo es el del DATO ABIERTO (`CO1.REQ`), que la
    // puerta no ve. Dejarlo en `null` y no meter acá el `CO1.NTC` es
    // deliberado: son dos espacios de identificadores distintos, y mezclarlos
    // rompería el emparejamiento del radar. El NTC viaja en `url_proceso`,
    // que es de donde el puente lo saca.
    id_secop: null,
    origen: 'secop_ii',
    radar: null,
    puerta: {
      turno_id: plan.turno_id,
      leidos: plan.leidos,
      confirmado_por: uid,
      palabra_origen: f.palabra_origen,
      admitido_con_duda: n.admitido_con_duda,
      motivo_duda: n.admitido_con_duda || porVerificar ? n.renglon.motivo : null,
      ...(n.automatico ? { automatico: true, por_verificar: porVerificar } : {}),
    },
    revisado_por: null,
    revisado_en: null,
    url_proceso: f.url_ficha ?? '',
    entidad: {
      nombre: f.entidad,
      nit: '',
      orden: '',
      departamento: '',
      ciudad: '',
    },
    objeto: f.objeto,
    categoria_unspsc: null,
    modalidad: 'minima_cuantia',
    presupuesto_oficial: f.cuantia_cop ?? n.precio_ficha ?? 0,
    lotes: 1,
    cronograma: {
      publicacion: f.publicacion_iso === null
        ? null
        : Timestamp.fromDate(new Date(f.publicacion_iso)),
      manifestacion,
      sorteo: null,
      // El plazo de ofertas del listado: sin uno abierto la fila no llega acá.
      cierre: f.ofertas_iso === null
        ? null
        : Timestamp.fromDate(new Date(f.ofertas_iso)),
      adjudicacion: null,
    },
    semaforo: s.semaforo,
    semaforo_motivos: s.motivos,
    semaforo_version: s.version,
    semaforo_calculado_en: ahora,
    override_manual: null,
    // Sin fecha no hay procedencia que registrar. Con la de la ficha queda
    // dicho que nadie la ha confirmado todavía.
    manifestacion_registro: manifestacion === null
      ? null
      : { por: uid, en: ahora, fuente: 'ficha_buscador' },
    // `revision_gerencia` NO se escribe: la regla de `update` lee dentro de ese
    // mapa, y con un `null` guardado rechaza cualquier cambio posterior.
    estado: 'detectada',
    motivo_descarte: null,
    oferta_neg: null,
    oferta_ganador: null,
    ganador: null,
    manifestaciones: null,
    ofertas_recibidas: null,
    migrado: false,
    capacidad_manual: null,
    // Nace SIN responsable. La regla admite '' o el uid de quien crea; '' es
    // lo honesto: confirmar un turno de lectura no es hacerse cargo de doce
    // procesos. El reparto es de la bandeja.
    responsable_uid: '',
    creado_por: uid,
    creado_en: ahora,
    actualizado_por: uid,
    actualizado_en: ahora,
    activa: true,
  }
}

/**
 * Doc id determinístico: `puerta_<ntc>`.
 *
 * Determinístico Y NO el del radar, que son dos decisiones.
 *
 * Determinístico porque es la única defensa real contra el doble clic y
 * contra el mismo lote entregado dos veces (el contrato de la extensión avisa
 * que puede pasar): con un id al azar, reintentar crea gemelos; con éste, la
 * transacción que lo lee aborta.
 *
 * No el del radar porque NO SE PUEDE: el radar lo arma con `CO1.REQ`, que la
 * puerta nunca ve, y los dos números no se corresponden. El prefijo propio
 * hace visible de dónde salió cada documento y evita fingir un parentesco que
 * no existe.
 */
export function docIdPuerta(noticeUid: string): string {
  return `puerta_${noticeUid.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
}
