'use strict';

/** Lo poco que se necesita de un bucket de `@google-cloud/storage`. */
function almacenDeBucket(bucket) {
  const noExiste = (e) => e && e.code === 404;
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
        if (noExiste(e)) return null;
        throw e;
      }
    },

    async descargar(ruta, generation) {
      try {
        const [bytes] = await bucket.file(ruta, { generation }).download();
        return bytes;
      } catch (e) {
        if (noExiste(e)) return null;
        throw e;
      }
    },

    /** Crea el objeto solo si no existe (`ifGenerationMatch: 0`). */
    async crear(ruta, bytes, { token }) {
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
        if (e && e.code === 412) return { creado: false };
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
