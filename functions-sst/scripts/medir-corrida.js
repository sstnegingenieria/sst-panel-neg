#!/usr/bin/env node
'use strict';

/**
 * Corrida completa de `unificarPdfPermiso` en el emulador, con los permisos y
 * PDF reales de producción (regla 11 de CLAUDE.md).
 *
 * De producción solo se LEE (peticiones GET, llave de lectura). Los datos pasan
 * de la memoria a los emuladores y desaparecen al cerrarlos: este script no
 * escribe archivos. Imprime ids, motivos, tiempos y memoria; nunca URL ni
 * nombres. Desde la raíz del repo:
 *
 *   npx firebase emulators:exec --project demo-neg --only firestore,storage \
 *     "node functions-sst/scripts/medir-corrida.js [--llave <lectura.json>]"
 *
 * El emulador pone a cada objeto la hora de la siembra, y la función decide con
 * la hora de creación cuál es la apertura original: la medición le devuelve la
 * hora REAL de cada objeto.
 *
 * Aparte mide el peor caso que la función admite (dos PDF sintéticos de casi
 * 25 MB). Verde: termina, sin documentos saltados y con al menos la mitad de
 * margen sobre el tiempo y la memoria configurados (con la memoria algo por
 * encima de la mitad avisa, y la cifra va en el PR; sobre el 75 % falla).
 */

const { fork } = require('child_process');
const crypto = require('crypto');

const PROYECTO = 'demo-neg';
const BUCKET = 'neg-sst-app.firebasestorage.app'; // el de las URL guardadas
const LIMITE_MS = 120_000;
const LIMITE_MIB = 512;
const PEOR = 'peor_caso_sintetico';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
  console.error('ERROR: solo contra emuladores (ver la cabecera del script).');
  process.exit(1);
}
process.env.GCLOUD_PROJECT = PROYECTO;
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: PROYECTO, storageBucket: BUCKET });

// ── Proceso hijo: ejecuta el código de la función y mide ────────────────────

async function medir({ ids, creados }) {
  require('../index'); // la memoria de la función incluye sus dependencias
  const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
  const { getStorage } = require('firebase-admin/storage');
  const { almacenDeBucket } = require('../lib/almacen');
  const { procesar } = require('../lib/procesar');

  const base = almacenDeBucket(getStorage().bucket(BUCKET));
  const almacen = {
    ...base,
    async metadata(ruta) {
      const m = await base.metadata(ruta);
      return m && creados[ruta] ? { ...m, creado: creados[ruta] } : m;
    },
  };
  const db = getFirestore();
  const pasada = async () => {
    const salida = [];
    for (const id of ids) {
      const t = Date.now();
      let resultado;
      try {
        const r = await procesar({
          id, db, almacen, bucket: BUCKET, hostEmulador: process.env.FIREBASE_STORAGE_EMULATOR_HOST,
          fecha: () => Timestamp.now(), borrar: FieldValue.delete(),
        });
        resultado = { enlazado: r.enlazado, razon: r.razon };
      } catch (e) {
        resultado = { error: e.code ? `código ${e.code}` : e.message };
      }
      const u = (await db.collection('formularios').doc(id).get()).data().unificacion;
      salida.push({ id, ms: Date.now() - t, estado: u ? [u.estado, u.motivo].filter(Boolean).join(':') : 'sin registro', ...resultado });
    }
    return salida;
  };
  const primera = await pasada();
  const segunda = await pasada();
  return { primera, segunda, picoMiB: Math.round(process.resourceUsage().maxRSS / 1024) };
}

const enHijo = (tarea) => new Promise((resolver, fallar) => {
  const hijo = fork(__filename, ['--hijo']);
  let respuesta;
  hijo.on('message', (m) => { respuesta = m; });
  hijo.on('exit', (codigo) => (respuesta ? resolver(respuesta) : fallar(new Error(`la medición murió (código ${codigo})`))));
  hijo.send(tarea);
});

// ── Siembra ─────────────────────────────────────────────────────────────────

async function subir(bucket, ruta, bytes) {
  await bucket.file(ruta).save(bytes, {
    resumable: false,
    metadata: { contentType: 'application/pdf', metadata: { firebaseStorageDownloadTokens: crypto.randomUUID() } },
  });
}

async function sembrarProduccion(rutaLlave, db, bucket) {
  const { fuenteSoloGet } = require('./unificar-existentes');
  const { TIPOS_PERMISO } = require('../lib/constantes');
  const { rutaValida, rutaDeUrl } = require('../lib/rutas');
  const fuente = await fuenteSoloGet(rutaLlave);
  const permisos = (await fuente.listar()).filter((p) => TIPOS_PERMISO.includes(p.datos.tipo));
  const creados = {};
  let bytesTotales = 0;
  for (const { id, datos } of permisos) {
    await db.collection('formularios').doc(id).set(datos);
    const rutas = [
      datos.pdf_storage_path,
      datos.pdf_apertura_storage_path,
      datos.pdf_cierre_storage_path,
      rutaDeUrl(datos.pdf_url, fuente.bucket),
      rutaDeUrl(datos.pdf_apertura_url, fuente.bucket),
      rutaDeUrl(datos.pdf_cierre_url, fuente.bucket),
      ...(Array.isArray(datos.versiones_apertura) ? datos.versiones_apertura : [])
        .flatMap((v) => [v?.pdf_storage_path, rutaDeUrl(v?.pdf_url, fuente.bucket)]),
    ];
    for (const ruta of new Set(rutas)) {
      if (!ruta || !rutaValida(ruta, id)) continue;
      const meta = await fuente.almacen.metadata(ruta);
      if (!meta) continue;
      const bytes = await fuente.almacen.descargar(ruta, meta.generation);
      await subir(bucket, ruta, bytes);
      creados[ruta] = meta.creado;
      bytesTotales += bytes.length;
    }
  }
  return { ids: permisos.map((p) => p.id).sort(), creados, bytesTotales };
}

/** Apertura y cierre de casi 25 MB cada uno: una imagen que no comprime. */
async function sembrarPeorCaso(db, bucket) {
  const { PDFDocument, PDFName } = require('pdf-lib');
  const { apertura, soloCierre } = require('../test/sinteticos');
  const { urlDeDescarga } = require('../lib/rutas');
  const inflar = async (pdf) => {
    const doc = await PDFDocument.load(pdf);
    const lado = 2850; // 2850² × 3 bytes ≈ 24,4 MB
    const imagen = doc.context.stream(crypto.randomBytes(lado * lado * 3), {
      Type: 'XObject', Subtype: 'Image', Width: lado, Height: lado, ColorSpace: 'DeviceRGB', BitsPerComponent: 8,
    });
    doc.getPage(0).node.setXObject(PDFName.of('Lleno'), doc.context.register(imagen));
    return Buffer.from(await doc.save());
  };
  const ruta = (n) => `pdfs/obra_sintetica/usuario_sintetico/${PEOR}/${n}.pdf`;
  const a = ruta('apertura_1');
  const c = ruta('cierre_2');
  const bytesA = await inflar(await apertura());
  const bytesC = await inflar(await soloCierre());
  await subir(bucket, a, bytesA);
  await subir(bucket, c, bytesC);
  const url = (r) => urlDeDescarga(BUCKET, r, 'sintetico', process.env.FIREBASE_STORAGE_EMULATOR_HOST);
  await db.collection('formularios').doc(PEOR).set({
    tipo: 'permiso_caliente',
    pdf_url: url(a),
    pdf_apertura_url: url(a),
    pdf_apertura_storage_path: a,
    pdf_cierre_url: url(c),
    pdf_cierre_storage_path: c,
  });
  return { ids: [PEOR], creados: {}, bytesTotales: bytesA.length + bytesC.length };
}

// ── Informe ─────────────────────────────────────────────────────────────────

function informe(titulo, semilla, r) {
  const mib = (b) => (b / 1024 / 1024).toFixed(1);
  const errores = [...r.primera, ...r.segunda].filter((x) => x.error);
  const escritos = r.segunda.filter((x) => x.enlazado);
  const maximo = Math.max(...r.primera.map((x) => x.ms));
  const total = r.primera.reduce((s, x) => s + x.ms, 0);
  const cuenta = {};
  r.primera.forEach((x) => { cuenta[x.estado] = (cuenta[x.estado] || 0) + 1; });
  console.log(`\n== ${titulo} ==`);
  console.log(`Documentos: ${r.primera.length} de ${semilla.ids.length}; PDF sembrados: ${mib(semilla.bytesTotales)} MiB`);
  Object.entries(cuenta).sort().forEach(([k, v]) => console.log(`  ${String(v).padStart(3)}  ${k}`));
  console.log(`Errores: ${errores.length}${errores.map((x) => `\n  ${x.id}: ${x.error}`).join('')}`);
  console.log(`Segunda pasada: ${escritos.length} documentos reescritos (se espera 0)`);
  console.log(`Tiempo: total ${(total / 1000).toFixed(1)} s; el más lento ${(maximo / 1000).toFixed(1)} s de ${LIMITE_MS / 1000} s`);
  console.log(`Memoria pico del proceso: ${r.picoMiB} MiB de ${LIMITE_MIB} MiB`);
  const bien = !errores.length && !escritos.length && r.primera.length === semilla.ids.length
    && maximo <= LIMITE_MS / 2 && r.picoMiB <= LIMITE_MIB * 0.75;
  if (!bien) console.log('ROJO: errores, documentos saltados, reescrituras o poco margen');
  else if (r.picoMiB > LIMITE_MIB / 2) console.log('VERDE CON AVISO: memoria por encima de la mitad; decir la cifra en el PR');
  else console.log('VERDE');
  return bien;
}

async function main() {
  const path = require('path');
  const { initializeApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const { getStorage } = require('firebase-admin/storage');
  const i = process.argv.indexOf('--llave');
  const llave = i > -1 ? process.argv[i + 1]
    : path.resolve(__dirname, '../../..', '_credenciales', 'neg-sst-app-lectura.json');

  initializeApp();
  const db = getFirestore();
  const bucket = getStorage().bucket(BUCKET);
  const reales = await sembrarProduccion(llave, db, bucket);
  const verdeReal = informe('Permisos reales', reales, await enHijo(reales));
  const peor = await sembrarPeorCaso(db, bucket);
  const verdePeor = informe('Peor caso admitido (sintético)', peor, await enHijo(peor));
  if (!verdeReal || !verdePeor) process.exitCode = 4;
}

if (process.argv.includes('--hijo')) {
  process.once('message', async (tarea) => {
    const { initializeApp } = require('firebase-admin/app');
    initializeApp();
    process.send(await medir(tarea), () => process.exit(0));
  });
} else {
  main().catch((e) => {
    console.error(`ERROR: ${e.message}`);
    process.exit(1);
  });
}
