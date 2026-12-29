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
  const ref = (id) => ({
    id,
    get: async () => ({
      exists: datos.has(id),
      data: () => (datos.has(id) ? copiar(datos.get(id)) : undefined),
    }),
  });
  const db = {
    datos,
    escrituras,
    /** Cambio hecho por la app o el panel, fuera de la función. */
    cambiar: actualizar,
    collection: () => ({ doc: ref }),
    runTransaction: async (fn) => fn({
      get: (r) => r.get(),
      update: (r, campos) => {
        escrituras.push({ id: r.id, campos });
        actualizar(r.id, campos);
      },
    }),
  };
  return db;
}

module.exports = { almacenFalso, dbFalsa, BUCKET, BORRAR };
