'use strict';

/**
 * Contra los emuladores de Firestore y Storage, con el Admin SDK y la función
 * exportada de verdad. Desde la raíz del repo: `npm run test:emulator:sst`.
 * (El nombre no lleva `.test.` para que Vitest no la recoja.)
 *
 * LÍMITE: el emulador de Storage ignora `ifGenerationMatch`; el camino del 412
 * se prueba con el doble de `test/procesar.test.js`.
 *
 * LÍMITE: el emulador NO aplica IAM. Toda corrida de la función va vigilada
 * (`test/guardia-firestore.js` y `test/guardia-storage.js`): tocar otra ruta de
 * Firestore que `formularios/{id}` del permiso, una operación que su rol no
 * permita, o listar, borrar o copiar en Storage hace fallar la prueba.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
  throw new Error('Solo contra emuladores: usa `npm run test:emulator:sst`.');
}
const PROYECTO = 'demo-neg';
const BUCKET = `${PROYECTO}.appspot.com`;
process.env.GCLOUD_PROJECT = PROYECTO;
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: PROYECTO, storageBucket: BUCKET });
const HOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST;

const { unificarPdfPermiso } = require('../index');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { PDFDocument } = require('pdf-lib');
const { almacenDeBucket } = require('../lib/almacen');
const { procesar } = require('../lib/procesar');
const { sha256 } = require('../lib/evaluar');
const { urlDeDescarga } = require('../lib/rutas');
const { apertura, soloCierre, completo, pdf, TITULO } = require('../test/sinteticos');
const script = require('../scripts/unificar-existentes');
const { vigilar } = require('../test/guardia-firestore');
const { vigilarStorage } = require('../test/guardia-storage');

const db = getFirestore();
const bucket = getStorage().bucket(BUCKET);
const almacen = almacenDeBucket(bucket);

/** Corre `fn` como la función del permiso `id`: Firestore y Storage vigilados. */
const vigilado = async (id, fn) => {
  const { resultado, llamadas } = await vigilar(db, id, () => vigilarStorage(HOST, fn));
  return { resultado: resultado.resultado, firestore: llamadas, storage: resultado.pedidos };
};
const correr = async (id, extra = {}) => (await vigilado(id, () => procesar({
  id, db, almacen, bucket: BUCKET, hostEmulador: HOST,
  fecha: () => Timestamp.now(), borrar: FieldValue.delete(), ...extra,
}))).resultado;
const doc = async (id) => (await db.collection('formularios').doc(id).get()).data();
const paginas = async (ruta) => {
  const [bytes] = await bucket.file(ruta).download();
  return (await PDFDocument.load(bytes)).getPageCount();
};

let consecutivo = 0;
/** Sube como la app: objeto + URL con token. */
async function subir(id, nombre, bytes, ruta = `pdfs/obra1/user1/${id}/${nombre}.pdf`) {
  consecutivo += 1;
  const token = `tk-${consecutivo}`;
  await bucket.file(ruta).save(bytes, {
    resumable: false,
    metadata: { contentType: 'application/pdf', metadata: { firebaseStorageDownloadTokens: token } },
  });
  return { ruta, url: urlDeDescarga(BUCKET, ruta, token, HOST) };
}

async function permiso(id, { bytesApertura, bytesCierre, antesDelCierre, ...extra } = {}) {
  const a = await subir(id, 'apertura_1', bytesApertura ?? await apertura());
  // Lo que se subió antes que el PDF de cierre es anterior al cierre.
  if (antesDelCierre) await antesDelCierre();
  await pausa();
  const c = await subir(id, 'cierre_2', bytesCierre ?? await soloCierre());
  await db.collection('formularios').doc(id).set({
    tipo: 'permiso_caliente',
    pdf_url: a.url,
    pdf_storage_path: a.ruta,
    pdf_apertura_url: a.url,
    pdf_apertura_storage_path: a.ruta,
    pdf_cierre_url: c.url,
    pdf_cierre_storage_path: c.ruta,
    revision_sst: { estado: 'pendiente' },
    ...extra,
  });
  return { a, c };
}

const corrida = `p${Date.now()}`;
// El reloj del emulador y el de esta prueba pueden diferir en milisegundos.
const pausa = () => new Promise((r) => { setTimeout(r, 100); });
const nuevoId = (n) => `${corrida}_${n}`;

describe('unificar contra emuladores', () => {
  it('une, enlaza una URL descargable y no toca pdf_url ni revision_sst', async () => {
    const id = nuevoId('ok');
    const { a } = await permiso(id);
    assert.deepEqual(await correr(id), { enlazado: true, razon: 'unificado' });
    const d = await doc(id);
    assert.equal(d.unificacion.estado, 'ok');
    assert.equal(d.pdf_url, a.url);
    assert.deepEqual(d.revision_sst, { estado: 'pendiente' });
    assert.equal(await paginas(d.pdf_unificado_storage_path), 4);
    const r = await fetch(d.pdf_unificado_url);
    assert.equal(r.status, 200);
    assert.equal(sha256(Buffer.from(await r.arrayBuffer())), d.pdf_unificado_sha256);
    for (const lado of ['apertura', 'cierre']) {
      const [bytes] = await bucket.file(d.unificacion[lado].copia_storage_path).download();
      assert.equal(sha256(bytes), d.unificacion[lado].sha256);
    }
    assert.equal((await correr(id)).razon, 'ya_unificado');
    assert.equal((await doc(id)).unificacion_historial, undefined);
  });

  it('corrección anterior al cierre: vuelve a unir y conserva la anterior en el historial', async () => {
    const id = nuevoId('correccion');
    let nueva;
    const { a } = await permiso(id, {
      antesDelCierre: async () => {
        nueva = await subir(id, 'apertura_3', await apertura('corregida', '— EN DOCUMENTO APARTE', 4));
      },
    });
    await correr(id);
    const primera = await doc(id);
    // La corrección llega al documento después de la primera unión.
    await db.collection('formularios').doc(id).update({
      pdf_url: nueva.url, pdf_storage_path: nueva.ruta,
      pdf_apertura_url: nueva.url, pdf_apertura_storage_path: nueva.ruta,
      versiones_apertura: [{ pdf_url: a.url, pdf_storage_path: a.ruta, motivo: 'reemplazada_por_correccion' }],
      fecha_cierre_servidor: Timestamp.now(),
    });
    assert.equal((await correr(id)).razon, 'unificado');
    const d = await doc(id);
    assert.equal(await paginas(d.pdf_unificado_storage_path), 5);
    assert.equal(d.unificacion_historial.length, 1);
    assert.equal(d.unificacion_historial[0].pdf_unificado_url, primera.pdf_unificado_url);
    const [existe] = await bucket.file(primera.pdf_unificado_storage_path).exists();
    assert.equal(existe, true);
  });

  it('carrera: las rutas cambian durante la unión', async () => {
    const id = nuevoId('carrera');
    let nueva;
    await permiso(id, {
      antesDelCierre: async () => { nueva = await subir(id, 'apertura_3', await apertura('corregida')); },
    });
    const lento = {
      ...almacen,
      crear: async (...args) => {
        await db.collection('formularios').doc(id).update({
          pdf_url: nueva.url, pdf_apertura_url: nueva.url, pdf_apertura_storage_path: nueva.ruta,
          fecha_cierre_servidor: Timestamp.now(),
        });
        return almacen.crear(...args);
      },
    };
    assert.deepEqual(await correr(id, { almacen: lento }), { enlazado: false, razon: 'fuentes_cambiaron' });
    assert.equal((await doc(id)).unificacion, undefined);
    assert.equal((await correr(id)).razon, 'unificado');
    assert.equal((await doc(id)).unificacion.apertura.storage_path, nueva.ruta);
  });

  it('refirmada después del cierre: se une la original', async () => {
    const id = nuevoId('refirmada');
    const { a } = await permiso(id);
    await db.collection('formularios').doc(id).update({ fecha_cierre_servidor: Timestamp.now() });
    await pausa();
    const nueva = await subir(id, 'apertura_refirmada', await apertura('refirmada', '— EN DOCUMENTO APARTE', 5));
    await db.collection('formularios').doc(id).update({
      pdf_url: nueva.url,
      pdf_apertura_url: nueva.url,
      pdf_apertura_storage_path: nueva.ruta,
      versiones_apertura: [{ pdf_url: a.url, pdf_storage_path: a.ruta, motivo: 'reemplazada_por_correccion' }],
    });
    assert.equal((await correr(id)).razon, 'unificado');
    const d = await doc(id);
    assert.equal(d.unificacion.apertura.storage_path, a.ruta);
    assert.deepEqual(d.unificacion.aperturas_descartadas.map((x) => x.posterior_al_cierre), [true]);
    assert.equal(await paginas(d.pdf_unificado_storage_path), 4);
    assert.equal((await correr(id)).razon, 'ya_unificado');
  });

  it('el cierre pierde su PDF: conserva el unificado y lo anota', async () => {
    const id = nuevoId('aviso');
    await permiso(id);
    await correr(id);
    await db.collection('formularios').doc(id).update({ pdf_cierre_url: null, pdf_cierre_storage_path: null });
    assert.deepEqual(await correr(id), { enlazado: true, razon: 'conservado_con_aviso' });
    assert.equal((await doc(id)).unificacion.estado, 'ok');
  });

  it('sin apertura anterior al cierre: revisar', async () => {
    const id = nuevoId('sin_original');
    await permiso(id, { fecha_cierre_servidor: Timestamp.fromMillis(Date.now() - 3600 * 1000) });
    await revisa(id, 'sin_apertura_original');
  });

  const revisa = async (id, motivo) => {
    assert.deepEqual(await correr(id), { enlazado: true, razon: motivo });
    const d = await doc(id);
    assert.equal(d.unificacion.estado, 'revisar');
    assert.equal(d.pdf_unificado_url, undefined);
    assert.equal((await correr(id)).enlazado, false);
    const [archivos] = await bucket.getFiles({ prefix: `permisos_unificados/${id}/` });
    assert.equal(archivos.length, 0);
  };

  it('falta la apertura', async () => {
    const id = nuevoId('sin_apertura');
    await permiso(id, { pdf_apertura_url: null, pdf_apertura_storage_path: null });
    await revisa(id, 'falta_apertura');
  });

  it('cierre de la app vieja (sin pdf_cierre_url)', async () => {
    const id = nuevoId('app_vieja');
    await permiso(id, { pdf_cierre_url: null, pdf_cierre_storage_path: null, fecha_cierre_servidor: Timestamp.now() });
    await revisa(id, 'cierre_app_anterior');
  });

  it('documento completo: anexa desde la página del título', async () => {
    const id = nuevoId('completo');
    await permiso(id, { bytesApertura: await apertura('A', '— PENDIENTE', 5), bytesCierre: await completo('V', 4) });
    assert.equal((await correr(id)).razon, 'unificado');
    const d = await doc(id);
    assert.deepEqual(d.unificacion.cierre.paginas_usadas, [4]);
    assert.equal(await paginas(d.pdf_unificado_storage_path), 6);
  });

  it('documento completo parcial o ambiguo', async () => {
    const id = nuevoId('ambiguo');
    await permiso(id, { bytesCierre: await pdf([[[690, 'datos']], [[690, 'fila'], [650, TITULO]]]) });
    await revisa(id, 'cierre_completo_ambiguo');
  });

  it('ruta maliciosa: apunta al PDF de otro formulario', async () => {
    const otro = nuevoId('victima');
    const ajeno = await subir(otro, 'cierre_1', await soloCierre('ajeno'));
    const id = nuevoId('malicioso');
    await permiso(id, { pdf_cierre_url: ajeno.url, pdf_cierre_storage_path: ajeno.ruta });
    await revisa(id, 'ruta_invalida');
  });

  it('origen inexistente', async () => {
    const id = nuevoId('sin_origen');
    const { c } = await permiso(id);
    await bucket.file(c.ruta).delete();
    await revisa(id, 'origen_no_encontrado');
  });

  it('la función exportada une, y descarta un evento de más de 24 h', async () => {
    const evento = async (id, time) => ({
      data: { after: await db.collection('formularios').doc(id).get() },
      params: { id },
      time,
    });
    const viejo = nuevoId('viejo');
    await permiso(viejo);
    // El evento se arma fuera: es lo que entrega el disparador, no una lectura de la función.
    const disparar = async (cual, time) => {
      const e = await evento(cual, time);
      return vigilado(cual, () => unificarPdfPermiso.run(e));
    };
    const descartado = await disparar(viejo, new Date(Date.now() - 25 * 3600 * 1000).toISOString());
    assert.deepEqual([descartado.firestore, descartado.storage], [[], []]);
    assert.equal((await doc(viejo)).unificacion, undefined);
    const id = nuevoId('funcion');
    await permiso(id);
    // Lectura, lectura dentro de la transacción y confirmación: nada más.
    const hecho = await disparar(id, new Date().toISOString());
    assert.deepEqual(hecho.firestore, ['batchGetDocuments', 'batchGetDocuments', 'commit']);
    // La guardia de Storage sí vio las lecturas y las subidas.
    assert.deepEqual([...new Set(hecho.storage)].sort(), ['GET', 'POST']);
    assert.equal((await doc(id)).unificacion.estado, 'ok');
  });

  // Control: sin esto, una guardia que no viera nada dejaría todo en verde.
  it('la guardia rechaza con el cliente real lo que el rol no permite', async () => {
    const id = nuevoId('guardia');
    const coleccion = db.collection('formularios');
    const ref = coleccion.doc(id);
    const operaciones = {
      consulta: () => coleccion.where('tipo', '==', 'permiso_caliente').get(),
      listado: () => coleccion.get(),
      'listado de documentos': () => coleccion.listDocuments(),
      'listado de colecciones': () => db.listCollections(),
      conteo: () => coleccion.count().get(),
      'consulta en transacción': () => db.runTransaction((tx) => tx.get(coleccion.limit(1))),
      add: () => coleccion.add({ a: 1 }),
      create: () => ref.create({ a: 1 }),
      set: () => ref.set({ a: 1 }),
      'set con merge': () => ref.set({ a: 1 }, { merge: true }),
      'set en transacción': () => db.runTransaction(async (tx) => { tx.set(ref, { a: 1 }); }),
      delete: () => ref.delete(),
    };
    for (const [nombre, operacion] of Object.entries(operaciones)) {
      await assert.rejects(vigilar(db, id, operacion), /prohibido/, nombre);
    }
    assert.equal((await ref.get()).exists, false);
  });

  it('la guardia rechaza rutas que no sean las del permiso, aunque se trague el error', async () => {
    const id = nuevoId('rutas');
    const ref = db.collection('formularios').doc(id);
    const otra = db.collection('ausentismos').doc(id);
    await ref.set({ a: 1 });
    await otra.set({ a: 1 });
    const operaciones = {
      'otra colección': () => otra.get(),
      'otro formulario': () => db.collection('formularios').doc(`${id}_otro`).get(),
      subcolección: () => ref.collection('privado').doc('detalle').get(),
      getAll: () => db.getAll(ref, otra),
      'en transacción': () => db.runTransaction((tx) => tx.get(otra)),
      'update ajeno': () => otra.update({ a: 2 }),
      'error tragado': async () => { await otra.get().catch(() => {}); },
    };
    for (const [nombre, operacion] of Object.entries(operaciones)) {
      await assert.rejects(vigilar(db, id, operacion), /prohibido.*(ausentismos|formularios)/, nombre);
    }
    assert.deepEqual((await otra.get()).data(), { a: 1 });
    await vigilar(db, id, () => ref.get());
  });

  it('la guardia de Storage rechaza listar, borrar y copiar con el cliente real', async () => {
    const id = nuevoId('storage');
    const { ruta } = await subir(id, 'apertura_1', await soloCierre());
    const archivo = bucket.file(ruta);
    const operaciones = {
      listar: () => bucket.getFiles(),
      borrar: () => archivo.delete(),
      'borrar por prefijo': () => bucket.deleteFiles({ prefix: `pdfs/obra1/user1/${id}/` }),
      copiar: () => archivo.copy(`${ruta}.copia`),
      mover: () => archivo.rename(`${ruta}.movido`),
      'unir objetos': () => bucket.combine([ruta], `${ruta}.unido`),
      'cambiar metadatos': () => archivo.setMetadata({ metadata: { a: '1' } }),
      'error tragado': async () => { await archivo.delete().catch(() => {}); },
    };
    for (const [nombre, operacion] of Object.entries(operaciones)) {
      await assert.rejects(vigilarStorage(HOST, operacion), /Storage prohibido/, nombre);
    }
    const [existe] = await archivo.exists();
    assert.equal(existe, true);
  });

  it('script de existentes: simula sin escribir, ejecuta con respaldo y restaura', async () => {
    const id = nuevoId('script');
    const viejo = nuevoId('script_viejo');
    await permiso(id);
    await permiso(viejo, { pdf_cierre_url: null, pdf_cierre_storage_path: null, fecha_cierre_servidor: Timestamp.now() });
    const respaldos = fs.mkdtempSync(path.join(os.tmpdir(), 'unificacion-'));
    const salida = [];
    const opciones = { fuente: script.fuenteAdmin(null), ids: [id, viejo], respaldos, log: (l) => salida.push(l) };
    try {
      await script.correr({ ...opciones, ejecutar: false });
      assert.equal((await doc(id)).unificacion, undefined);
      assert.deepEqual(fs.readdirSync(respaldos), []);

      const { carpeta, fallos } = await script.correr({ ...opciones, ejecutar: true });
      assert.equal(fallos, 0);
      assert.equal((await doc(id)).unificacion.estado, 'ok');
      assert.equal((await doc(viejo)).unificacion.motivo, 'cierre_app_anterior');
      const manifiesto = JSON.parse(fs.readFileSync(path.join(carpeta, id, 'pdfs.json'), 'utf8'));
      assert.equal(manifiesto.length, 2);
      for (const m of manifiesto) {
        assert.equal(sha256(fs.readFileSync(path.join(carpeta, id, m.archivo))), m.sha256);
      }
      // La salida no lleva URL ni tokens.
      assert.equal(salida.some((l) => /https?:|token/i.test(l)), false);

      await script.restaurar(carpeta, { fuente: opciones.fuente, ejecutar: true, log: () => {} });
      for (const uno of [id, viejo]) {
        const d = await doc(uno);
        assert.equal(d.unificacion, undefined);
        assert.equal(d.pdf_unificado_url, undefined);
        assert.equal(d.tipo, 'permiso_caliente');
      }
    } finally {
      fs.rmSync(respaldos, { recursive: true, force: true });
    }
  });

  describe('Storage: ningún cliente llega a permisos_unificados/', () => {
    let entorno;
    before(async () => {
      const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
      const [host, puerto] = HOST.split(':');
      entorno = await initializeTestEnvironment({
        projectId: PROYECTO,
        storage: { host, port: Number(puerto), rules: fs.readFileSync(path.join(__dirname, '../../storage.rules'), 'utf8') },
      });
    });
    after(async () => { await entorno.cleanup(); });

    it('ni lee ni escribe, autenticado o anónimo', async () => {
      const { assertFails } = require('@firebase/rules-unit-testing');
      const id = nuevoId('reglas');
      await permiso(id);
      await correr(id);
      const ruta = (await doc(id)).pdf_unificado_storage_path;
      for (const ctx of [entorno.authenticatedContext('user1', { rol: 'admin' }), entorno.unauthenticatedContext()]) {
        const almacenamiento = ctx.storage(`gs://${BUCKET}`);
        await assertFails(almacenamiento.ref(ruta).getDownloadURL());
        await assertFails(almacenamiento.ref(ruta).getMetadata());
        await assertFails(almacenamiento.ref(`permisos_unificados/${id}/x/unificado.pdf`)
          .put(new Uint8Array([1]), { contentType: 'application/pdf' }).then());
      }
    });
  });
});
