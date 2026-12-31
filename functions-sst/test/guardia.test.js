// @vitest-environment node
/**
 * Controles negativos: si la función usara algo que su rol propio no permite, la
 * guardia y el doble de Firestore la harían fallar. Los mismos controles con el
 * cliente real del Admin SDK están en `test-emulador/unificar.emu.js` (aquí no se
 * carga, para que `npm test` no dependa de instalar `functions-sst/`).
 */
const http = require('node:http');
const { vigilar, prohibido } = require('./guardia-firestore');
const { vigilarStorage, prohibidoStorage } = require('./guardia-storage');
const { dbFalsa } = require('./dobles');

const nombre = (ruta) => `projects/demo-neg/databases/(default)/documents/${ruta}`;
const PROPIO = nombre('formularios/form1');
const actualizar = (ruta) => ({ update: { name: ruta }, currentDocument: { exists: true } });
const actualizacion = actualizar(PROPIO);

describe('guardia de Firestore: qué llamadas permite la función', () => {
  it.each([
    ['get', 'batchGetDocuments', { documents: [PROPIO] }],
    ['deshacer una transacción', 'rollback', {}],
    ['update', 'commit', { writes: [actualizacion] }],
    ['transacción sin escrituras', 'commit', { writes: [] }],
  ])('permite: %s', (_nombre, metodo, peticion) => {
    expect(prohibido(metodo, peticion, 'form1')).toBeNull();
  });

  it.each([
    ['consulta', 'runQuery', {}],
    ['conteo', 'runAggregationQuery', {}],
    ['listado de documentos', 'listDocuments', {}],
    ['listado de colecciones', 'listCollectionIds', {}],
    ['escritura masiva', 'batchWrite', {}],
    ['set', 'commit', { writes: [{ update: { name: PROPIO } }] }],
    ['create', 'commit', { writes: [{ update: { name: PROPIO }, currentDocument: { exists: false } }] }],
    ['delete', 'commit', { writes: [{ delete: PROPIO }] }],
    ['un borrado entre actualizaciones', 'commit', { writes: [actualizacion, { delete: PROPIO }] }],
    ['lectura de otra colección', 'batchGetDocuments', { documents: [nombre('ausentismos/form1')] }],
    ['lectura de otro formulario', 'batchGetDocuments', { documents: [nombre('formularios/form2')] }],
    ['lectura de una subcolección', 'batchGetDocuments', { documents: [nombre('formularios/form1/privado/x')] }],
    ['lectura de otra ruta junto a la propia', 'batchGetDocuments', { documents: [PROPIO, nombre('users/u1')] }],
    ['escritura en otra colección', 'commit', { writes: [actualizar(nombre('users/form1'))] }],
  ])('rechaza: %s', (_nombre, metodo, peticion) => {
    expect(prohibido(metodo, peticion, 'form1')).not.toBeNull();
  });

  it('falla aunque el código vigilado se trague el error', async () => {
    const db = { request: async () => ({}), requestStream: async () => ({}) };
    await expect(vigilar(db, 'form1', async () => { await db.requestStream('runQuery', false, {}).catch(() => {}); }))
      .rejects.toThrow(/runQuery/);
  });
});

describe('guardia de Storage', () => {
  it.each([
    ['metadata', 'GET', '/b/bk/o/pdfs%2Fa.pdf?'],
    ['descarga', 'GET', '/storage/v1/b/bk/o/pdfs%2Fa.pdf?alt=media&generation=1'],
    ['subida', 'POST', '/upload/storage/v1/b/bk/o?uploadType=multipart&name=x'],
  ])('permite: %s', (_nombre, metodo, ruta) => {
    expect(prohibidoStorage(metodo, ruta)).toBeNull();
  });

  it.each([
    ['listar', 'GET', '/b/bk/o?prefix=pdfs%2F'],
    ['borrar', 'DELETE', '/b/bk/o/pdfs%2Fa.pdf'],
    ['copiar', 'POST', '/b/bk/o/pdfs%2Fa.pdf/rewriteTo/b/bk/o/x.pdf'],
    ['mover', 'POST', '/b/bk/o/pdfs%2Fa.pdf/moveTo/o/x.pdf'],
    ['unir objetos', 'POST', '/b/bk/o/x.pdf/compose'],
    ['cambiar metadatos', 'PATCH', '/b/bk/o/pdfs%2Fa.pdf'],
  ])('rechaza: %s', (_nombre, metodo, ruta) => {
    expect(prohibidoStorage(metodo, ruta)).not.toBeNull();
  });

  it('falla aunque el código vigilado se trague el error', async () => {
    await expect(vigilarStorage('127.0.0.1:1', async () => {
      try {
        http.request({ hostname: '127.0.0.1', port: 1, method: 'DELETE', path: '/b/bk/o/a' });
      } catch (_) { /* tragado a propósito */ }
    })).rejects.toThrow(/DELETE/);
  });
});

describe('guardia de Firestore: el doble de las pruebas unitarias', () => {
  const formulario = (db) => db.collection('formularios').doc('form1');
  it.each([
    ['where', (db) => db.collection('formularios').where('tipo', '==', 'x')],
    ['get de colección', (db) => db.collection('formularios').get()],
    ['listDocuments', (db) => db.collection('formularios').listDocuments()],
    ['add', (db) => db.collection('formularios').add({})],
    ['set', (db) => formulario(db).set({})],
    ['create', (db) => formulario(db).create({})],
    ['delete', (db) => formulario(db).delete()],
    ['doc sin id', (db) => db.collection('formularios').doc()],
    ['batch', (db) => db.batch()],
    ['set en transacción', (db) => db.runTransaction(async (tx) => tx.set(formulario(db), {}))],
  ])('rechaza: %s', async (_nombre, operacion) => {
    const db = dbFalsa({ form1: {} });
    await expect((async () => operacion(db))()).rejects.toThrow(/prohibido/);
  });
});
