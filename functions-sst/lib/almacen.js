'use strict';

/**
 * Lo poco que se necesita de un bucket de `@google-cloud/storage`.
 *
 * La cuenta de la función lee y crea por prefijo: ni borra ni lista. Sin listar,
 * un objeto inexistente puede responder 403 en vez de 404; con
 * `prohibidoEsAusente(ruta)` ese 403 se avisa y se trata como inexistente (no
 * reintenta, y se vuelve a mirar en la siguiente escritura). Sin él, se lanza.
 */
function almacenDeBucket(bucket, { prohibidoEsAusente } = {}) {
  const noExiste = (e) => e && e.code === 404;
  const ausente = (e, ruta) => {
    if (noExiste(e)) return true;
    if (e?.code !== 403 || !prohibidoEsAusente) return false;
    prohibidoEsAusente(ruta);
    return true;
  };
  /** Solo un `metadata` que responde demuestra que el objeto existe. */
  const existe = async (ruta) => {
    try {
      await bucket.file(ruta).getMetadata();
      return true;
    } catch (e) {
      if (noExiste(e) || e?.code === 403) return false;
      throw e;
    }
  };
  return {
    async metadata(ruta) {
      try {
        const [m] = await bucket.file(ruta).getMetadata();
        return {
          generation: String(m.generation),
          size: Number(m.size),
          creado: Date.parse(m.timeCreated),
          token: m.metadata?.firebaseStorageDownloadTokens ?? null,
        };
      } catch (e) {
        if (ausente(e, ruta)) return null;
        throw e;
      }
    },

    async descargar(ruta, generation) {
      try {
        const [bytes] = await bucket.file(ruta, { generation }).download();
        return bytes;
      } catch (e) {
        if (ausente(e, ruta)) return null;
        throw e;
      }
    },

    /** Crea el objeto solo si no existe (`ifGenerationMatch: 0`). */
    async crear(ruta, bytes, { token }) {
      // Sin permiso de borrar, subir sobre un objeto puede dar 403 y no 412.
      if (await existe(ruta)) return { creado: false };
      try {
        await bucket.file(ruta).save(bytes, {
          resumable: false,
          preconditionOpts: { ifGenerationMatch: 0 },
          metadata: {
            contentType: 'application/pdf',
            ...(token ? { metadata: { firebaseStorageDownloadTokens: token } } : {}),
          },
        });
        return { creado: true };
      } catch (e) {
        if (e?.code === 412) return { creado: false }; // otra ejecución ganó
        if (e?.code === 403 && await existe(ruta)) return { creado: false };
        throw e;
      }
    },
  };
}

/** Bucket de Storage del proyecto. */
function nombreBucket(env = process.env) {
  const proyecto = env.GCLOUD_PROJECT || env.GOOGLE_CLOUD_PROJECT;
  if (proyecto === 'neg-sst-app') return 'neg-sst-app.firebasestorage.app';
  let config = {};
  try {
    config = JSON.parse(env.FIREBASE_CONFIG || '{}');
  } catch (_) {
    config = {};
  }
  return config.storageBucket || `${proyecto}.appspot.com`;
}

module.exports = { almacenDeBucket, nombreBucket };
