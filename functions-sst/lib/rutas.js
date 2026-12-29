'use strict';

/**
 * Las rutas y URL de un permiso las escribe el CLIENTE. Antes de leer nada con
 * el Admin SDK (que se salta las reglas de Storage) hay que comprobar que la
 * ruta es un PDF de ESE formulario y que coincide con la de su URL. La URL nunca
 * se descarga: solo se lee su ruta.
 */

const HOST_FIREBASE = 'firebasestorage.googleapis.com';

/** `pdfs/{obra}/{usuario}/{formulario}/{archivo}.pdf` del formulario `id`. */
function rutaValida(ruta, id) {
  if (typeof ruta !== 'string' || ruta.length > 1024) return false;
  const partes = ruta.split('/');
  return (
    partes.length === 5 &&
    partes[0] === 'pdfs' &&
    partes[3] === id &&
    partes.every((p) => p !== '' && p !== '.' && p !== '..') &&
    partes[4].endsWith('.pdf')
  );
}

/**
 * Ruta del objeto que lleva una URL de descarga de Firebase Storage, o null si
 * la URL no es de ese bucket. `hostEmulador` ("127.0.0.1:9199") solo en pruebas.
 */
function rutaDeUrl(url, bucket, hostEmulador) {
  if (typeof url !== 'string') return null;
  let u;
  try {
    u = new URL(url);
  } catch (_) {
    return null;
  }
  const deFirebase = u.protocol === 'https:' && u.host === HOST_FIREBASE;
  const deEmulador = !!hostEmulador && u.protocol === 'http:' && u.host === hostEmulador;
  if (!deFirebase && !deEmulador) return null;
  const m = /^\/v0\/b\/([^/]+)\/o\/([^/]+)$/.exec(u.pathname);
  if (!m || m[1] !== bucket) return null;
  try {
    return decodeURIComponent(m[2]);
  } catch (_) {
    return null;
  }
}

/** URL de descarga con token, en el mismo formato que `getDownloadURL`. */
function urlDeDescarga(bucket, ruta, token, hostEmulador) {
  const base = hostEmulador ? `http://${hostEmulador}` : `https://${HOST_FIREBASE}`;
  return `${base}/v0/b/${bucket}/o/${encodeURIComponent(ruta)}?alt=media&token=${token}`;
}

module.exports = { rutaValida, rutaDeUrl, urlDeDescarga };
