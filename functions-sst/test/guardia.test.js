// @vitest-environment node
/**
 * Controles negativos: si la función usara algo que su rol propio no permite, la
 * guardia y el doble de Firestore la harían fallar. Los mismos controles con el
 * cliente real del Admin SDK están en `test-emulador/unificar.emu.js` (aquí no se
 * carga, para que `npm test` no dependa de instalar `functions-sst/`).
 */
const { vigilar, prohibido } = require('./guardia-firestore');
const { dbFalsa } = require('./dobles');

const actualizacion = { update: {}, currentDocument: { exists: true } };

describe('guardia de Firestore: qué llamadas permite el rol', () => {
  it.each([
    ['get', 'batchGetDocuments', {}],
    ['deshacer una transacción', 'rollback', {}],
    ['update', 'commit', { writes: [actualizacion] }],
    ['transacción sin escrituras', 'commit', { writes: [] }],
  ])('permite: %s', (_nombre, metodo, peticion) => {
    expect(prohibido(metodo, peticion)).toBeNull();
  });

  it.each([
    ['consulta', 'runQuery', {}],
    ['conteo', 'runAggregationQuery', {}],
    ['listado de documentos', 'listDocuments', {}],
    ['listado de colecciones', 'listCollectionIds', {}],
    ['escritura masiva', 'batchWrite', {}],
    ['set', 'commit', { writes: [{ update: {} }] }],
    ['create', 'commit', { writes: [{ update: {}, currentDocument: { exists: false } }] }],
    ['delete', 'commit', { writes: [{ delete: 'x' }] }],
    ['un borrado entre actualizaciones', 'commit', { writes: [actualizacion, { delete: 'x' }] }],
  ])('rechaza: %s', (_nombre, metodo, peticion) => {
    expect(prohibido(metodo, peticion)).not.toBeNull();
  });

  it('falla aunque el código vigilado se trague el error', async () => {
    const db = { request: async () => ({}), requestStream: async () => ({}) };
    await expect(vigilar(db, async () => { await db.requestStream('runQuery', false, {}).catch(() => {}); }))
      .rejects.toThrow(/runQuery/);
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
