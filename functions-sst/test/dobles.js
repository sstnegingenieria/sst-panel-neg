'use strict';

/** Bucket y Firestore en memoria, con lo poco que usa la función. */

const { urlDeDescarga } = require('../lib/rutas');

const BUCKET = 'demo-neg.appspot.com';
const BORRAR = Symbol('borrar');
const copiar = (v) => structuredClone(v);

function almacenFalso() {
  const objetos = new Map();
  let generacion = 1000;
  let reloj = 0;
  const lecturas = [];
  return {
    objetos,
    lecturas,
    /** Como la subida de la app: devuelve `{url, ruta}`. `creado` en ms. */
    subir(ruta, bytes, token = 'tk', creado = undefined) {
      generacion += 1;
      reloj = creado ?? reloj + 1000;
      objetos.set(ruta, { bytes, generation: String(generacion), token, creado: reloj });
      return { ruta, url: urlDeDescarga(BUCKET, ruta, token) };
    },
    async metadata(ruta) {
      lecturas.push(ruta);
      const o = objetos.get(ruta);
      return o ? { generation: o.generation, size: o.bytes.length, creado: o.creado, token: o.token } : null;
    },
    async descargar(ruta, generation) {
      lecturas.push(ruta);
      const o = objetos.get(ruta);
      return o && o.generation === generation ? o.bytes : null;
    },
    async crear(ruta, bytes, { token }) {
      if (objetos.has(ruta)) return { creado: false };
      this.subir(ruta, bytes, token ?? null);
      return { creado: true };
    },
  };
}

/**
 * Lo que el rol propio de la función permite es leer y actualizar por ruta:
 * pedirle al doble cualquier otra cosa (where, set, create, delete, add, list…)
 * revienta la prueba.
 */
const soloEsto = (nombre, objeto) => new Proxy(objeto, {
  get(t, p) {
    if (p in t || typeof p === 'symbol' || p === 'then') return t[p];
    throw new Error(`Firestore prohibido para la función: ${nombre}.${p}`);
  },
});

function dbFalsa(docs = {}) {
  const datos = new Map(Object.entries(docs));
  const escrituras = [];
  const actualizar = (id, campos) => {
    const d = copiar(datos.get(id));
    for (const [k, v] of Object.entries(campos)) {
      if (v === BORRAR) delete d[k];
      else d[k] = v;
    }
    datos.set(id, d);
  };
  const ref = (id) => {
    // `doc()` sin id genera uno nuevo: solo sirve para crear.
    if (typeof id !== 'string' || !id) throw new Error('Firestore prohibido para la función: doc() sin id');
    return soloEsto('doc', {
      id,
      get: async () => soloEsto('snapshot', {
        exists: datos.has(id),
        data: () => (datos.has(id) ? copiar(datos.get(id)) : undefined),
      }),
    });
  };
  return soloEsto('db', {
    datos,
    escrituras,
    /** Cambio hecho por la app o el panel, fuera de la función. */
    cambiar: actualizar,
    collection: () => soloEsto('collection', { doc: ref }),
    runTransaction: async (fn) => fn(soloEsto('transaction', {
      get: (r) => r.get(),
      update: (r, campos) => {
        if (!datos.has(r.id)) throw new Error('update de un documento que no existe');
        escrituras.push({ id: r.id, campos });
        actualizar(r.id, campos);
      },
    })),
  });
}

module.exports = { almacenFalso, dbFalsa, BUCKET, BORRAR };
