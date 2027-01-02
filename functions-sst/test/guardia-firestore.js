'use strict';

/**
 * El emulador NO aplica IAM. La cuenta de la función tiene un rol propio
 * (`iam/firestore-por-ruta.yaml`): leer y actualizar documentos por ruta, nada
 * más. Esta guardia revisa cada llamada que el cliente REAL de Firestore le
 * mandaría al servidor —que es lo que IAM evalúa— y rechaza cualquier otra.
 *
 * Además, la única ruta admitida es `formularios/{id}` del permiso del evento.
 * IAM no acota por colección: esta guardia es la única barrera.
 */

const SIN_ESCRIBIR = new Set(['beginTransaction', 'rollback']);

/** `null` si la función puede hacerlo sobre el permiso `id`; si no, qué se intentó. */
function prohibido(metodo, peticion, id) {
  const propio = `/databases/(default)/documents/formularios/${id}`;
  const ajeno = (nombre) => !nombre?.endsWith(propio);
  const relativa = (nombre) => nombre?.split('/documents/')[1];
  if (metodo === 'batchGetDocuments') {
    const otra = (peticion.documents ?? []).find(ajeno);
    return otra ? `lectura de ${relativa(otra)}` : null;
  }
  if (SIN_ESCRIBIR.has(metodo)) return null;
  // runQuery, listDocuments, listCollectionIds, runAggregationQuery, batchWrite, listen…
  if (metodo !== 'commit') return metodo;
  for (const escritura of peticion.writes ?? []) {
    if (escritura.delete) return 'commit: borrado';
    // Solo `update()` exige que el documento exista; `set()` y `create()` piden entities.create.
    if (!escritura.update || escritura.currentDocument?.exists !== true) return 'commit: set o create';
    if (ajeno(escritura.update.name)) return `escritura en ${relativa(escritura.update.name)}`;
  }
  return null;
}

/**
 * Corre `fn`, como la función del permiso `id`, con el cliente `db` vigilado.
 * Lanza si hubo alguna llamada no permitida, aunque el código vigilado se haya
 * tragado el error.
 * @returns {Promise<{resultado: *, llamadas: string[]}>}
 */
async function vigilar(db, id, fn) {
  const { request, requestStream } = db;
  const llamadas = [];
  const infracciones = [];
  const revisar = (metodo, peticion) => {
    llamadas.push(metodo);
    const que = prohibido(metodo, peticion, id);
    if (!que) return;
    infracciones.push(que);
    throw Object.assign(new Error(`Firestore prohibido para la función: ${que}`), { code: 7 });
  };
  db.request = async function (metodo, peticion, ...resto) {
    revisar(metodo, peticion);
    return request.call(this, metodo, peticion, ...resto);
  };
  db.requestStream = async function (metodo, bidireccional, peticion, ...resto) {
    revisar(metodo, peticion);
    return requestStream.call(this, metodo, bidireccional, peticion, ...resto);
  };
  let resultado;
  try {
    resultado = await fn();
  } finally {
    db.request = request;
    db.requestStream = requestStream;
    if (infracciones.length) {
      // eslint-disable-next-line no-unsafe-finally
      throw new Error(`Firestore prohibido para la función: ${infracciones.join(', ')}`);
    }
  }
  return { resultado, llamadas };
}

module.exports = { vigilar, prohibido };
