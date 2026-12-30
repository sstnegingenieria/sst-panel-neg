'use strict';

/**
 * Lleva un plan de `evaluar` a Storage y Firestore.
 * Orden: subir → transacción que relee y solo enlaza si las fuentes siguen
 * siendo las que se unieron. Nunca toca `pdf_url` ni `revision_sst`.
 */

const crypto = require('crypto');
const { VERSION_ALGORITMO, MAX_HISTORIAL, PREFIJO_UNIFICADOS } = require('./constantes');
const { sha256 } = require('./evaluar');
const { huellaDeFuentes, huellaDescartadas } = require('./fuentes');
const { urlDeDescarga } = require('./rutas');

/**
 * Sube las copias de los originales usados y el unificado, en una carpeta que
 * ninguna regla de Storage abre a los clientes. Nada se sobrescribe: si el
 * objeto ya existe (reintento), manda lo que está guardado.
 */
async function subir(id, plan, { almacen, bucket, hostEmulador }) {
  const base = `${PREFIJO_UNIFICADOS}/${id}/${plan.clave}`;
  const copias = { apertura: `${base}/apertura.pdf`, cierre: `${base}/cierre.pdf` };
  for (const lado of ['apertura', 'cierre']) {
    await almacen.crear(copias[lado], plan.bytes[lado], {});
  }
  const ruta = `${base}/unificado.pdf`;
  let token = crypto.randomUUID();
  let huella = sha256(plan.bytes.unificado);
  const { creado } = await almacen.crear(ruta, plan.bytes.unificado, { token });
  if (!creado) {
    const meta = await almacen.metadata(ruta);
    const guardado = meta && (await almacen.descargar(ruta, meta.generation));
    if (!guardado || !meta.token) throw new Error('el unificado existente no se puede leer');
    huella = sha256(guardado);
    token = meta.token.split(',')[0];
  }
  return { ruta, copias, sha256: huella, url: urlDeDescarga(bucket, ruta, token, hostEmulador) };
}

/** Campos a escribir sobre `datos`, o null si el documento ya está así. */
function camposDelPlan(datos, plan, subida, { fecha, borrar }) {
  if (plan.accion === 'avisar') {
    // El unificado y lo que se usó para hacerlo quedan como estaban.
    if (datos.unificacion?.estado !== 'ok') return null;
    return {
      unificacion: {
        ...datos.unificacion,
        aviso: plan.aviso,
        apertura_vigente_url: plan.aperturaVigenteUrl,
        aperturas_descartadas: plan.descartadas,
        fecha,
      },
    };
  }
  const comun = {
    clave_rutas: plan.claveRutas,
    version_algoritmo: VERSION_ALGORITMO,
    fecha,
    // Con estas dos el panel sabe si sigue al día y avisa lo que no entró.
    apertura_vigente_url: plan.aperturaVigenteUrl,
    aperturas_descartadas: plan.descartadas,
  };
  const unificacion = plan.accion === 'unir'
    ? {
        ...comun,
        estado: 'ok',
        motivo: null,
        clave: plan.clave,
        sello: plan.sello,
        // Solo al unir: la vigente quedó usada o descartada por las reglas. Un
        // aviso conserva el valor anterior.
        apertura_juzgada_url: plan.aperturaVigenteUrl,
        apertura: { ...plan.apertura, copia_storage_path: subida.copias.apertura },
        cierre: { ...plan.cierre, copia_storage_path: subida.copias.cierre },
      }
    : {
        ...comun,
        estado: 'revisar',
        motivo: plan.motivo,
        detalle: plan.detalle,
        clave: null,
        apertura: plan.apertura,
        cierre: plan.cierre,
      };

  const previa = datos.unificacion;
  const igual = previa &&
    !previa.aviso &&
    previa.estado === unificacion.estado &&
    previa.motivo === unificacion.motivo &&
    previa.clave === unificacion.clave &&
    previa.clave_rutas === unificacion.clave_rutas &&
    (previa.apertura?.url ?? null) === (unificacion.apertura?.url ?? null) &&
    (previa.cierre?.url ?? null) === (unificacion.cierre?.url ?? null) &&
    (previa.apertura_vigente_url ?? null) === unificacion.apertura_vigente_url &&
    huellaDescartadas(previa.aperturas_descartadas) === huellaDescartadas(unificacion.aperturas_descartadas);
  if (igual) return null;

  const campos = { unificacion };
  if (plan.accion === 'unir') {
    campos.pdf_unificado_url = subida.url;
    campos.pdf_unificado_storage_path = subida.ruta;
    campos.pdf_unificado_sha256 = subida.sha256;
  } else if (datos.pdf_unificado_url !== undefined) {
    // En revisión no queda un unificado "vigente": pasa al historial.
    campos.pdf_unificado_url = borrar;
    campos.pdf_unificado_storage_path = borrar;
    campos.pdf_unificado_sha256 = borrar;
  }

  if (previa) {
    const anterior = { ...previa };
    for (const c of ['pdf_unificado_url', 'pdf_unificado_storage_path', 'pdf_unificado_sha256']) {
      if (datos[c] !== undefined) anterior[c] = datos[c];
    }
    const historial = Array.isArray(datos.unificacion_historial) ? datos.unificacion_historial : [];
    campos.unificacion_historial = [...historial, anterior].slice(-MAX_HISTORIAL);
  }
  return campos;
}

/**
 * @param {object} p
 * @param {string} p.id
 * @param {object} p.plan      de `evaluar` (accion 'unir', 'revisar' o 'avisar')
 * @param {string} p.huella    `huellaDeFuentes` del documento evaluado
 * @param {object} p.db        Firestore del Admin SDK
 * @param {function} p.fecha   () => marca de tiempo (no sentinel: va al historial)
 * @param {*} p.borrar         FieldValue.delete()
 * @returns {{enlazado: boolean, razon: string}}
 */
async function aplicar({ id, plan, huella, db, almacen, bucket, hostEmulador, fecha, borrar }) {
  const subida = plan.accion === 'unir' ? await subir(id, plan, { almacen, bucket, hostEmulador }) : null;
  const ref = db.collection('formularios').doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { enlazado: false, razon: 'documento_borrado' };
    const actual = snap.data();
    // La escritura que las cambió dispara su propio evento.
    if (huellaDeFuentes(actual) !== huella) return { enlazado: false, razon: 'fuentes_cambiaron' };
    const campos = camposDelPlan(actual, plan, subida, { fecha: fecha(), borrar });
    if (!campos) return { enlazado: false, razon: 'ya_estaba' };
    tx.update(ref, campos);
    const razones = { unir: 'unificado', revisar: plan.motivo, avisar: 'conservado_con_aviso' };
    return { enlazado: true, razon: razones[plan.accion] };
  });
}

module.exports = { aplicar, camposDelPlan };
