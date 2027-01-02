'use strict';

/**
 * La cuenta de la función lee objetos por su nombre y crea unificados: ni lista,
 * ni borra, ni copia. Esta guardia revisa cada petición HTTP que sale hacia el
 * emulador de Storage, venga del cliente que venga, y rechaza todo lo demás.
 */

const http = require('node:http');

const OBJETO = /^(?:\/download)?(?:\/storage\/v1)?\/b\/[^/]+\/o\/[^/]+$/;
const SUBIDA = /^\/upload\/storage\/v1\/b\/[^/]+\/o$/;

/** `null` si está permitido; si no, qué se intentó (sin la consulta de la URL). */
function prohibidoStorage(metodo, ruta) {
  const [camino] = ruta.split('?');
  if (metodo === 'GET' && OBJETO.test(camino)) return null;
  if (metodo === 'POST' && SUBIDA.test(camino)) return null;
  return `${metodo} ${camino}`;
}

/**
 * Corre `fn` con las peticiones a `host` (`anfitrión:puerto`) vigiladas. Lanza si
 * hubo alguna no permitida, aunque el código vigilado se haya tragado el error.
 * @returns {Promise<{resultado: *, pedidos: string[]}>}  métodos usados
 */
async function vigilarStorage(host, fn) {
  const real = http.request;
  const pedidos = [];
  const infracciones = [];
  http.request = function (...args) {
    const [a, b] = args;
    const url = typeof a === 'string' || a instanceof URL ? new URL(a) : null;
    const destino = url ? url.host : `${a.hostname ?? a.host}:${a.port}`;
    if (destino === host) {
      const metodo = ((url ? b?.method : a.method) ?? 'GET').toUpperCase();
      pedidos.push(metodo);
      const que = prohibidoStorage(metodo, url ? url.pathname : a.path);
      if (que) {
        infracciones.push(que);
        throw new Error(`Storage prohibido para la función: ${que}`);
      }
    }
    return real.apply(this, args);
  };
  let resultado;
  try {
    resultado = await fn();
  } finally {
    http.request = real;
    if (infracciones.length) {
      // eslint-disable-next-line no-unsafe-finally
      throw new Error(`Storage prohibido para la función: ${infracciones.join(', ')}`);
    }
  }
  return { resultado, pedidos };
}

module.exports = { vigilarStorage, prohibidoStorage };
