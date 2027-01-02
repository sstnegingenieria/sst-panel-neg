#!/usr/bin/env node
'use strict';

/**
 * Unifica los permisos que ya existían antes de desplegar `unificarPdfPermiso`.
 * Usa EL MISMO código de la función (`lib/evaluar.js` y `lib/aplicar.js`).
 *
 * SIMULA por defecto (solo lectura: únicamente peticiones GET, con la llave de
 * LECTURA). Imprime por id si es unificable y por qué; nunca URL ni nombres.
 *
 *   node scripts/unificar-existentes.js [--llave <lectura.json>] [--ids a,b]
 *
 * MODO REAL (cuenta: LA LLAVE DE ESCRITURA, entregada para este acto). Antes de
 * escribir respalda los documentos completos y los PDF involucrados:
 *
 *   node scripts/unificar-existentes.js --ejecutar --llave <escritura.json> [--ids a,b]
 *
 * La llave necesita Firestore (roles/datastore.user) y, sobre el bucket,
 * leer y crear objetos (roles/storage.objectViewer + objectCreator). La llave
 * de escritura habitual es solo Datastore: hace falta ese permiso acotado.
 *
 * RESTAURAR (devuelve los campos `pdf_unificado_*`, `unificacion` y
 * `unificacion_historial` a como estaban en el respaldo; no toca nada más).
 * Solo en los documentos cuya `unificacion` siga siendo la de esa corrida:
 *
 *   node scripts/unificar-existentes.js --restaurar <carpeta>                        (simula)
 *   node scripts/unificar-existentes.js --restaurar <carpeta> --ejecutar --llave <escritura.json>
 *
 * OJO: con la función desplegada, restaurar es una escritura y ella volverá a
 * unir. Para que la restauración se quede, primero se retira la función.
 * Los objetos creados en `permisos_unificados/` no se borran (ningún cliente
 * los alcanza).
 */

const fs = require('fs');
const path = require('path');

const { TIPOS_PERMISO, CAMPOS_PROTEGIDOS } = require('../lib/constantes');
const { evaluar, sha256 } = require('../lib/evaluar');
const { huellaDeFuentes, milisegundos } = require('../lib/fuentes');
const { aplicar } = require('../lib/aplicar');
const { almacenDeBucket, nombreBucket } = require('../lib/almacen');
const { rutaValida } = require('../lib/rutas');

const PROYECTO = 'neg-sst-app';
const BUCKET_PROD = 'neg-sst-app.firebasestorage.app';
// …/<repo>/functions-sst/scripts → la carpeta que contiene el repo.
const RAIZ = path.resolve(__dirname, '../../..');
const LLAVE_LECTURA = path.join(RAIZ, '_credenciales', 'neg-sst-app-lectura.json');

function argumentos(argv) {
  const a = { ejecutar: false, llave: null, ids: null, restaurar: null, respaldos: path.join(RAIZ, '_respaldos') };
  for (let i = 0; i < argv.length; i += 1) {
    const v = argv[i];
    const siguiente = () => {
      const s = argv[(i += 1)];
      if (!s || s.startsWith('--')) throw new Error(`falta el valor de ${v}`);
      return s;
    };
    if (v === '--ejecutar') a.ejecutar = true;
    else if (v === '--llave') a.llave = siguiente();
    else if (v === '--ids') a.ids = siguiente().split(',').map((s) => s.trim()).filter(Boolean);
    else if (v === '--restaurar') a.restaurar = siguiente();
    else if (v === '--respaldos') a.respaldos = siguiente();
    else throw new Error(`argumento desconocido: ${v}`);
  }
  if (a.ejecutar && !a.llave && !process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('--ejecutar exige --llave <ruta de la llave de escritura>');
  }
  return a;
}

// ── Lectura de producción solo con GET ──────────────────────────────────────

function valor(v) {
  if ('mapValue' in v) return campos(v.mapValue.fields);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(valor);
  if ('nullValue' in v) return null;
  if ('integerValue' in v) return Number(v.integerValue);
  return Object.values(v)[0];
}
const campos = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, valor(v)]));

async function fuenteSoloGet(rutaLlave) {
  const { cert } = require('firebase-admin/app');
  const llave = JSON.parse(fs.readFileSync(rutaLlave, 'utf8'));
  if (llave.project_id !== PROYECTO) throw new Error(`la llave no es del proyecto ${PROYECTO}`);
  const { access_token: token } = await cert(llave).getAccessToken();
  const get = async (url) => {
    const r = await fetch(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 404) return null;
    // Sin la URL en el mensaje: no hace falta y evita filtrar rutas.
    if (!r.ok) throw Object.assign(new Error(`lectura fallida (HTTP ${r.status})`), { code: r.status });
    return r;
  };
  const objeto = (ruta) => `https://storage.googleapis.com/storage/v1/b/${BUCKET_PROD}/o/${encodeURIComponent(ruta)}`;
  return {
    bucket: BUCKET_PROD,
    async listar() {
      const base = `https://firestore.googleapis.com/v1/projects/${PROYECTO}/databases/(default)/documents/formularios?pageSize=300`;
      const salida = [];
      let pagina = '';
      do {
        const j = await (await get(base + (pagina ? `&pageToken=${encodeURIComponent(pagina)}` : ''))).json();
        for (const d of j.documents || []) {
          salida.push({ id: d.name.split('/').pop(), datos: campos(d.fields) });
        }
        pagina = j.nextPageToken || '';
      } while (pagina);
      return salida;
    },
    almacen: {
      async metadata(ruta) {
        const r = await get(objeto(ruta));
        if (!r) return null;
        const m = await r.json();
        return { generation: String(m.generation), size: Number(m.size), creado: Date.parse(m.timeCreated), token: null };
      },
      async descargar(ruta, generation) {
        const r = await get(`${objeto(ruta)}?alt=media&generation=${generation}`);
        return r ? Buffer.from(await r.arrayBuffer()) : null;
      },
      crear: async () => { throw new Error('el simulacro no escribe'); },
    },
  };
}

// ── Admin SDK (modo real, restauración y pruebas en emulador) ───────────────

function fuenteAdmin(rutaLlave) {
  const { initializeApp, cert, getApps } = require('firebase-admin/app');
  const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
  const { getStorage } = require('firebase-admin/storage');
  const emulador = !!process.env.FIRESTORE_EMULATOR_HOST;
  const bucket = emulador ? nombreBucket() : BUCKET_PROD;
  let app = getApps()[0];
  if (!app) {
    if (emulador) {
      app = initializeApp();
    } else {
      const llave = JSON.parse(fs.readFileSync(rutaLlave, 'utf8'));
      if (llave.project_id !== PROYECTO) throw new Error(`la llave no es del proyecto ${PROYECTO}`);
      app = initializeApp({ credential: cert(llave), projectId: PROYECTO, storageBucket: bucket });
    }
  }
  const db = getFirestore(app);
  return {
    db,
    bucket,
    hostEmulador: process.env.FIREBASE_STORAGE_EMULATOR_HOST,
    fecha: () => Timestamp.now(),
    borrar: FieldValue.delete(),
    almacen: almacenDeBucket(getStorage(app).bucket(bucket)),
    async listar() {
      const s = await db.collection('formularios').where('tipo', 'in', TIPOS_PERMISO).get();
      return s.docs.map((d) => ({ id: d.id, datos: d.data() }));
    },
  };
}

// ── Evaluación e informe ────────────────────────────────────────────────────

async function planear(fuente, ids) {
  const todos = await fuente.listar();
  const permisos = todos
    .filter((p) => TIPOS_PERMISO.includes(p.datos.tipo) && (!ids || ids.includes(p.id)))
    .sort((a, b) => a.id.localeCompare(b.id));
  const planes = [];
  for (const { id, datos } of permisos) {
    try {
      const plan = await evaluar({
        id, datos, almacen: fuente.almacen, bucket: fuente.bucket, hostEmulador: fuente.hostEmulador,
      });
      planes.push({ id, datos, plan });
    } catch (e) {
      planes.push({ id, datos, plan: { accion: 'error', razon: e.code ? `HTTP ${e.code}` : e.message } });
    }
  }
  return planes;
}

function linea({ id, datos, plan }) {
  const cabeza = `${id.padEnd(22)} ${datos.tipo.replace('permiso_', '').padEnd(20)}`;
  if (plan.accion === 'error') return `${cabeza} NO  ERROR de lectura: ${plan.razon}`;
  if (plan.accion === 'avisar') {
    return `${cabeza} --  conserva el unificado y anota: ${plan.aviso.motivo}`;
  }
  if (plan.accion === 'unir') {
    const { apertura, cierre } = plan;
    const forma = cierre.es_completo
      ? `documento completo, págs. ${cierre.paginas_usadas.join(',')} de ${cierre.paginas}`
      : 'solo cierre';
    const total = apertura.paginas + cierre.paginas_usadas.length;
    const cual = plan.aperturaElegida === 'vigente' ? 'vigente' : 'anterior';
    const fuera = plan.descartadas.length ? `; descartadas ${plan.descartadas.length}` : '';
    const { sello } = plan;
    const marca = sello.estado === 'puesto'
      ? `sello en pág. ${sello.pagina} → pág. ${sello.apunta_a}`
      : `sello ${sello.estado} (${sello.motivo})`;
    return `${cabeza} SÍ  apertura ${cual} ${apertura.paginas} págs. + cierre (${forma}) = ${total}${fuera}; ${marca}`;
  }
  if (plan.accion === 'revisar') {
    return `${cabeza} NO  revisar: ${plan.motivo}${plan.detalle ? ` (${plan.detalle})` : ''}`;
  }
  return `${cabeza} NO  ${plan.razon}`;
}

function resumen(planes) {
  const cuenta = {};
  for (const { plan } of planes) {
    const claves = {
      unir: 'unificable',
      revisar: `revisar:${plan.motivo}`,
      avisar: `aviso:${plan.aviso?.motivo}`,
      error: 'error_de_lectura',
    };
    const k = claves[plan.accion] ?? plan.razon;
    cuenta[k] = (cuenta[k] || 0) + 1;
  }
  const sellos = {};
  for (const { plan } of planes) {
    if (plan.accion !== 'unir') continue;
    const k = plan.sello.estado === 'puesto' ? 'puesto' : `${plan.sello.estado}:${plan.sello.motivo}`;
    sellos[k] = (sellos[k] || 0) + 1;
  }
  const filas = (c) => Object.entries(c).sort().map(([k, v]) => `  ${String(v).padStart(3)}  ${k}`).join('\n');
  return Object.keys(sellos).length ? `${filas(cuenta)}\nSello en los unificables:\n${filas(sellos)}` : filas(cuenta);
}

// ── Respaldo y restauración ─────────────────────────────────────────────────

function codificar(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(codificar);
  if (Buffer.isBuffer(v)) return { __bytes: v.toString('base64') };
  if (typeof v.toDate === 'function') return { __timestamp: [v.seconds, v.nanoseconds] };
  if (typeof v.latitude === 'number' && typeof v.isEqual === 'function') return { __geo: [v.latitude, v.longitude] };
  if (typeof v.path === 'string' && v.firestore) return { __ref: v.path };
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, codificar(x)]));
}

function decodificar(v, db) {
  const { Timestamp, GeoPoint } = require('firebase-admin/firestore');
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => decodificar(x, db));
  if (v.__timestamp) return new Timestamp(...v.__timestamp);
  if (v.__geo) return new GeoPoint(...v.__geo);
  if (v.__ref) return db.doc(v.__ref);
  if (v.__bytes) return Buffer.from(v.__bytes, 'base64');
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decodificar(x, db)]));
}

/**
 * Deja en `carpeta/{id}/` el documento completo y cada PDF que referencia
 * (solo rutas del propio formulario). Devuelve los que quedaron respaldados
 * enteros: los demás no se escriben (sin listar, un objeto inexistente puede
 * responder 403) y la corrida sigue.
 */
async function respaldar(fuente, planes, carpeta, log) {
  const listos = [];
  for (const plan of planes) {
    const dir = path.join(carpeta, plan.id);
    try {
      await respaldarUno(fuente, plan, dir);
      listos.push(plan);
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true }); // a medias no sirve para restaurar
      log(`${plan.id}  FALLO: no se pudo respaldar (${e.code ? `código ${e.code}` : 'error'}); no se escribe`);
    }
  }
  return listos;
}

async function respaldarUno(fuente, { id, datos }, dir) {
  const { rutaDeUrl } = require('../lib/rutas');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'documento.json'), JSON.stringify(codificar(datos), null, 2), { flag: 'wx' });
  const rutas = new Set([
    datos.pdf_storage_path,
    datos.pdf_apertura_storage_path,
    datos.pdf_cierre_storage_path,
    datos.pdf_unificado_storage_path,
    rutaDeUrl(datos.pdf_url, fuente.bucket, fuente.hostEmulador),
    ...(Array.isArray(datos.versiones_apertura) ? datos.versiones_apertura : []).map((v) => v?.pdf_storage_path),
  ]);
  const manifiesto = [];
  for (const ruta of rutas) {
    const propia = rutaValida(ruta, id) || String(ruta).startsWith(`permisos_unificados/${id}/`);
    if (!ruta || !propia) continue;
    const meta = await fuente.almacen.metadata(ruta);
    if (!meta) {
      manifiesto.push({ ruta, existe: false });
      continue;
    }
    const bytes = await fuente.almacen.descargar(ruta, meta.generation);
    if (!bytes) throw new Error(`no se pudo respaldar un PDF de ${id}`);
    const archivo = `${sha256(ruta).slice(0, 8)}_${path.posix.basename(ruta)}`;
    fs.writeFileSync(path.join(dir, archivo), bytes, { flag: 'wx' });
    manifiesto.push({ ruta, existe: true, generation: meta.generation, sha256: sha256(bytes), archivo });
  }
  fs.writeFileSync(path.join(dir, 'pdfs.json'), JSON.stringify(manifiesto, null, 2), { flag: 'wx' });
}

async function restaurar(carpeta, { fuente, ejecutar, log }) {
  const ids = fs.readdirSync(carpeta, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  // La marca de tiempo que la corrida puso en cada `unificacion` que escribió.
  const { fecha_ms: marca } = JSON.parse(fs.readFileSync(path.join(carpeta, 'corrida.json'), 'utf8'));
  const deLaCorrida = (datos) => milisegundos(datos?.unificacion?.fecha) === marca;
  const actuales = new Map((await fuente.listar()).map((p) => [p.id, p.datos]));
  let restaurados = 0;
  for (const id of ids) {
    const antes = JSON.parse(fs.readFileSync(path.join(carpeta, id, 'documento.json'), 'utf8'));
    const previos = CAMPOS_PROTEGIDOS.filter((c) => antes[c] !== undefined);
    let vale = deLaCorrida(actuales.get(id));
    if (vale && ejecutar) {
      const cambios = Object.fromEntries(CAMPOS_PROTEGIDOS.map((c) => [
        c, antes[c] === undefined ? fuente.borrar : decodificar(antes[c], fuente.db),
      ]));
      const ref = fuente.db.collection('formularios').doc(id);
      vale = await fuente.db.runTransaction(async (tx) => {
        if (!deLaCorrida((await tx.get(ref)).data())) return false;
        tx.update(ref, cambios);
        return true;
      });
    }
    if (!vale) {
      log(`${id}  se deja: su unificación actual no es la que escribió esa corrida`);
      continue;
    }
    restaurados += 1;
    log(`${id}  volver a: ${previos.length ? previos.join(', ') : 'sin campos de unificación'}`);
  }
  log(ejecutar ? `Restaurados: ${restaurados}.` : `SIMULACRO: se restaurarían ${restaurados}. Nada se escribió.`);
}

// ── Programa ────────────────────────────────────────────────────────────────

/**
 * @param {object} p `fuente` (listar + almacen + bucket, y en modo real db,
 *   fecha y borrar), `ejecutar`, `ids`, `respaldos`, `log`.
 */
async function correr({ fuente, ejecutar, ids, respaldos, log, ahora = new Date() }) {
  const planes = await planear(fuente, ids);
  planes.forEach((p) => log(linea(p)));
  log(`\nPermisos: ${planes.length}\n${resumen(planes)}`);
  const noEstan = (ids ?? []).filter((id) => !planes.some((p) => p.id === id));
  if (noEstan.length) log(`\nNo encontrados entre los permisos: ${noEstan.join(', ')}`);
  const sinLeer = planes.filter((p) => p.plan.accion === 'error').length;
  if (sinLeer) log(`\nFallos de lectura: ${sinLeer}`);
  let fallos = sinLeer + noEstan.length;
  const aEscribir = planes.filter((p) => ['unir', 'revisar', 'avisar'].includes(p.plan.accion));
  if (!ejecutar) {
    log(`\nSIMULACRO: no se escribió nada. Con --ejecutar se escribirían ${aEscribir.length} documentos.`);
    return { planes, carpeta: null, fallos };
  }
  if (!aEscribir.length) {
    log('\nNada que escribir.');
    return { planes, carpeta: null, fallos };
  }
  const sello = ahora.toISOString().replace(/[:.]/g, '-');
  const carpeta = path.join(respaldos, `unificacion_${sello}`);
  // Una sola marca de tiempo para toda la corrida: con ella se reconoce después.
  const marca = fuente.fecha();
  fs.mkdirSync(carpeta, { recursive: true });
  fs.writeFileSync(path.join(carpeta, 'corrida.json'), JSON.stringify({ fecha_ms: milisegundos(marca) }), { flag: 'wx' });
  const respaldados = await respaldar(fuente, aEscribir, carpeta, log);
  fallos += aEscribir.length - respaldados.length;
  log(`\nRespaldo de ${respaldados.length} documentos en ${carpeta}`);
  for (const { id, datos, plan } of respaldados) {
    try {
      const r = await aplicar({
        id,
        plan,
        huella: huellaDeFuentes(datos),
        db: fuente.db,
        almacen: fuente.almacen,
        bucket: fuente.bucket,
        hostEmulador: fuente.hostEmulador,
        fecha: () => marca,
        borrar: fuente.borrar,
      });
      log(`${id}  ${r.enlazado ? 'escrito' : 'sin cambios'}: ${r.razon}`);
    } catch (e) {
      fallos += 1;
      log(`${id}  ERROR: ${e.code ? `HTTP ${e.code}` : e.message}`);
    }
  }
  log(`\nTerminado. Fallos: ${fallos}. Restaurar: --restaurar "${carpeta}" --ejecutar --llave <ruta>`);
  return { planes, carpeta, fallos };
}

async function main() {
  const a = argumentos(process.argv.slice(2));
  const log = (s) => console.log(s);
  const emulador = !!process.env.FIRESTORE_EMULATOR_HOST;
  if (a.restaurar) {
    const origen = a.ejecutar || emulador ? fuenteAdmin(a.llave) : await fuenteSoloGet(a.llave || LLAVE_LECTURA);
    return restaurar(a.restaurar, { fuente: origen, ejecutar: a.ejecutar, log });
  }
  const fuente = a.ejecutar || emulador ? fuenteAdmin(a.llave) : await fuenteSoloGet(a.llave || LLAVE_LECTURA);
  log(a.ejecutar ? 'MODO REAL — CUENTA: LLAVE DE ESCRITURA\n' : 'SIMULACRO (solo lectura)\n');
  const { fallos } = await correr({ fuente, ejecutar: a.ejecutar, ids: a.ids, respaldos: a.respaldos, log });
  if (fallos) process.exitCode = 1;
  return undefined;
}

module.exports = { argumentos, correr, restaurar, fuenteAdmin, fuenteSoloGet, codificar, decodificar };

if (require.main === module) {
  main().catch((e) => {
    console.error(`ERROR: ${e.message}`);
    process.exitCode = 1;
  });
}
