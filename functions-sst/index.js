'use strict';

/**
 * Codebase `sst` de Cloud Functions.
 *
 *   unificarPdfPermiso — junta la apertura y el cierre de un permiso de trabajo
 *   en un solo PDF y lo enlaza en `formularios/{id}` (`pdf_unificado_*`).
 *
 * `pdf_url` no se toca (la app y las correcciones lo sobrescriben) ni tampoco
 * `revision_sst`.
 */

const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { logger } = require('firebase-functions');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');

const { TIPOS_PERMISO } = require('./lib/constantes');
const { almacenDeBucket, nombreBucket } = require('./lib/almacen');
const { procesar } = require('./lib/procesar');

if (!getApps().length) initializeApp();

// Con `retry: true`, un fallo que no se arregla solo dejaría el evento vivo una
// semana: pasado un día se descarta.
const EDAD_MAXIMA_MS = 24 * 60 * 60 * 1000;

exports.unificarPdfPermiso = onDocumentWritten(
  {
    document: 'formularios/{id}',
    region: 'us-central1',
    retry: true,
    memory: '512MiB',
    timeoutSeconds: 120,
    concurrency: 1,
    maxInstances: 3,
    serviceAccount: 'permisos-pdf@neg-sst-app.iam.gserviceaccount.com',
  },
  async (event) => {
    const despues = event.data?.after;
    if (!despues?.exists || !TIPOS_PERMISO.includes(despues.data().tipo)) return;
    const { id } = event.params;
    if (Date.now() - Date.parse(event.time) > EDAD_MAXIMA_MS) {
      logger.error('unificar: evento de más de 24 h, se descarta', { id });
      return;
    }
    const bucket = nombreBucket();
    const resultado = await procesar({
      id,
      db: getFirestore(),
      almacen: almacenDeBucket(getStorage().bucket(bucket), {
        prohibidoEsAusente: (ruta) => logger.warn('unificar: Storage respondió 403, se trata como inexistente', { id, ruta }),
      }),
      bucket,
      hostEmulador: process.env.FIREBASE_STORAGE_EMULATOR_HOST,
      fecha: () => Timestamp.now(),
      borrar: FieldValue.delete(),
    });
    // Solo id y motivo: nunca URL (llevan token) ni datos del permiso.
    if (resultado.enlazado || resultado.razon === 'fuentes_cambiaron') {
      logger.info('unificar', { id, resultado: resultado.razon });
    }
  },
);
