/**
 * LAS ÚNICAS RUTAS QUE LA OBLIGACIÓN DE CIERRE PUEDE TOCAR.
 *
 * ── POR QUÉ ESTE ARCHIVO EXISTE Y NO SE AMPLIÓ EL DEL RADAR ────────────────
 *
 * La obligación vive en el codebase `radar` (necesita el mismo bundle de
 * TypeScript) pero es **otra función, con otro schedule y otra cuenta de
 * servicio**. Su alcance de escritura es distinto del del radar: el radar no
 * escribe avisos y la obligación no escribe licitaciones. Mezclarlas en una
 * sola lista blanca haría que cada una pudiera escribir donde la otra —
 * exactamente lo que la lista blanca existe para impedir.
 *
 * `RUTAS_ESCRITURA_RADAR` queda INTACTA, con sus dos entradas y su test.
 *
 * ── LO QUE ESTO CONTROLA, Y LO QUE NO ──────────────────────────────────────
 *
 * La obligación corre con `avisos-licitacion@neg-sst-app.iam.gserviceaccount.com`
 * y el rol `roles/datastore.user`. Igual que con el radar: ese rol es
 * **todo-o-nada sobre la base de datos** (IAM no llega a nivel de colección y
 * los clientes de servidor OMITEN las Security Rules), así que **lo único que
 * impide que esta función escriba en `users` o en `proyectos` es este
 * archivo** — y su test, que lee el CÓDIGO FUENTE de la función.
 *
 * Un límite que vive solo en el código es una intención; con test es un
 * control.
 *
 * ── LA LECTURA DE `users` ES ACOTADA POR DOS LADOS ─────────────────────────
 *
 * `users` aparece acá como ruta de LECTURA, nunca de escritura. Y de lo que
 * lee, solo `uid` y `rol` viajan a lo que se escribe: lo fija
 * `proyectarUsuario` en `obligacionCierre.ts` y su test, con un documento de
 * `users` lleno de datos personales.
 */

/** La colección que la obligación VIGILA. Solo lectura para ella. */
export const COL_LICITACIONES_OBL = 'licitaciones'

/** La colección de usuarios. SOLO LECTURA, y solo `uid` + `rol` + `estado`. */
export const COL_USERS_OBL = 'users'

/**
 * La proyección del estado de la obligación, UN documento por licitación.
 * Un solo escritor server-side (patrón `verificaciones_sst` /
 * `compras_proyecto`): `create/update/delete: if false` en las reglas.
 */
export const COL_AVISOS_LICITACION = 'avisos_licitacion'

/**
 * Los avisos. **Colección COMPARTIDA con el subsistema SST** (la app Flutter
 * la lee filtrando `user_id == uid`): la obligación solo CREA documentos con
 * `tipo: 'licitacion_cierre'` dirigidos a roles de panel. Ni modifica los
 * documentos de SST ni borra nada.
 */
export const COL_NOTIFICACIONES = 'notificaciones'

/**
 * El registro de las corridas de la obligación. Mismo patrón que
 * `configuracion/radar_secop` y `configuracion/censo_consecutivos`: lo escribe
 * solo su función con Admin SDK y el panel lo lee por el match genérico de
 * `configuracion`. **Consecuencia práctica: no hace falta regla nueva para
 * esto** — la única regla nueva del punto 6 es la de `avisos_licitacion`.
 */
export const RUTA_ESTADO_OBLIGACION = 'configuracion/obligacion_cierre'

/**
 * El estado del RADAR, que la obligación lee y NUNCA escribe (no está en
 * `RUTAS_ESCRITURA_OBLIGACION`, y `validarRutaEscrituraObligacion` lo
 * rechazaría). El literal se declara acá, con todos los demás, para que el
 * test del código fuente lo reconozca como legítimo.
 */
export const RUTA_ESTADO_RADAR_LEIDO = 'configuracion/radar_secop'

/**
 * Las TRES formas de ruta que la obligación puede ESCRIBIR, en texto legible.
 * Es la lista que el test fija: si crece, el diff se ve.
 */
export const RUTAS_ESCRITURA_OBLIGACION: readonly string[] = [
  `${COL_AVISOS_LICITACION}/{licitacionId}`,
  `${COL_NOTIFICACIONES}/{avisoId}`,
  RUTA_ESTADO_OBLIGACION,
]

/**
 * Las rutas que la obligación LEE además de las que escribe. Declaradas para
 * que el test del código fuente sepa qué literales son legítimos: una ruta de
 * lectura no autoriza una escritura, pero tampoco debería aparecer sin
 * declararse.
 */
export const RUTAS_LECTURA_OBLIGACION: readonly string[] = [
  `${COL_LICITACIONES_OBL}/{docId}`,
  `${COL_USERS_OBL}/{uid}`,
  // SOLO LECTURA, y de un documento de configuración: es como la obligación se
  // entera de que el radar dejó una corrida a mitad para poder tocar la
  // campana. El radar no puede avisar de su propia muerte, y abrirle
  // `notificaciones` sería agrandar justo lo que su lista blanca acota.
  RUTA_ESTADO_RADAR_LEIDO,
]

/** Las colecciones que la obligación CONSULTA (una consulta necesita colección). */
export const COLECCIONES_CONSULTA_OBLIGACION: readonly string[] = [
  COL_LICITACIONES_OBL,
  COL_USERS_OBL,
]

export const rutaAvisoLicitacion = (licitacionId: string): string =>
  `${COL_AVISOS_LICITACION}/${licitacionId}`

export const rutaNotificacion = (avisoId: string): string =>
  `${COL_NOTIFICACIONES}/${avisoId}`

/** Un segmento de ruta de Firestore válido para lo que escribe la obligación. */
function segmentoValido(s: string): boolean {
  if (s === '' || s === '.' || s === '..') return false
  return /^[A-Za-z0-9_.-]+$/.test(s)
}

/**
 * ¿Es una ruta que la obligación PUEDE escribir?
 *
 * Tres formas, y nada más:
 *  · `avisos_licitacion/<licitacionId>` — exactamente dos segmentos.
 *  · `notificaciones/<avisoId>` — exactamente dos segmentos.
 *  · `configuracion/obligacion_cierre` — exacto. Ningún otro documento de
 *    `configuracion`: los demás tienen otros dueños (el léxico, el horario,
 *    los indicadores, el semáforo).
 *
 * Las subcolecciones quedan FUERA a propósito, y `licitaciones` también: la
 * obligación **no escribe el documento de la licitación**. Escribir ahí movería
 * `fecha_actualizacion` y `actualizado_por` en cada corrida y el proceso
 * parecería «movido» todos los días sin que nadie lo moviera — ruido justo en
 * el campo que dice si alguien lo atendió.
 */
export function esRutaDeEscrituraObligacion(ruta: string): boolean {
  if (typeof ruta !== 'string' || ruta === '') return false
  if (ruta !== ruta.trim()) return false
  const partes = ruta.split('/')
  if (!partes.every(segmentoValido)) return false
  if (ruta === RUTA_ESTADO_OBLIGACION) return true
  if (partes.length !== 2) return false
  return partes[0] === COL_AVISOS_LICITACION || partes[0] === COL_NOTIFICACIONES
}

/**
 * Devuelve la ruta si la obligación puede escribirla; si no, LANZA.
 *
 * Lanzar y no devolver `false` es deliberado: una corrida que falla
 * ruidosamente es un problema que se ve; una que escribe en la colección
 * equivocada es un problema que se descubre meses después.
 */
export function validarRutaEscrituraObligacion(ruta: string): string {
  if (!esRutaDeEscrituraObligacion(ruta)) {
    throw new Error(
      `RUTA NO PERMITIDA PARA LA OBLIGACIÓN: "${ruta}". `
      + `La obligación solo escribe en ${RUTAS_ESCRITURA_OBLIGACION.join(', ')}. `
      + 'Si un bloque nuevo necesita otra ruta, agrégala a '
      + 'RUTAS_ESCRITURA_OBLIGACION con su caso en el test — no por acá.',
    )
  }
  return ruta
}

/**
 * LA CUENTA DE SERVICIO DE LA OBLIGACIÓN — propia, no la del radar.
 *
 * Decisión de Giovanny (3-dic-2026): cuenta separada, para que si una de las
 * dos funciones se compromete la otra no herede su alcance.
 *
 * ⚠ **SU CREACIÓN EN IAM ES PASO PREVIO AL DESPLIEGUE**, con la cuenta
 * PROPIETARIA, en la sesión con Giovanny. Que el deploy FALLE si la cuenta no
 * existe es lo correcto: es una compuerta, no un problema. El comando exacto
 * está en `docs/obligacion-cierre-despliegue.md`.
 */
export const CUENTA_SERVICIO_OBLIGACION =
  'avisos-licitacion@neg-sst-app.iam.gserviceaccount.com'
