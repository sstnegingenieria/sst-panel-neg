'use strict';

/**
 * De dónde sale cada lado. REGLA DEL DUEÑO: se unifica con la apertura
 * ORIGINAL, nunca con una refirmada después del cierre.
 *
 * Candidatas = `pdf_apertura_url` actual + `versiones_apertura`. Se descartan
 * las marcadas `refirmada: true` y las cuyo objeto de Storage se creó DESPUÉS
 * del cierre. De las que quedan, la más reciente (una corrección hecha antes de
 * cerrar sí vale).
 */

const texto = (v) => (typeof v === 'string' && v !== '' ? v : null);
const esMapa = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const versionesDe = (datos) => (Array.isArray(datos.versiones_apertura) ? datos.versiones_apertura.filter(esMapa) : []);

/** Milisegundos de un Timestamp, Date, número o ISO; null si no lo es. */
function milisegundos(v) {
  if (v === null || v === undefined) return null;
  if (typeof v.toMillis === 'function') return v.toMillis();
  const n = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(n) ? n : null;
}

/** La hora del cierre: la del servidor, la del teléfono o la del PDF de cierre. */
const horaDelCierre = (datos, creadoCierre) =>
  milisegundos(datos.fecha_cierre_servidor) ?? milisegundos(datos.fecha_cierre_dispositivo) ?? creadoCierre;

/**
 * Sin leer Storage. `rutaEnUrl` solo se usa cuando falta la ruta guardada
 * (permisos abiertos con la app anterior): se toma la de la propia URL y pasa
 * por las mismas validaciones.
 */
function aperturasCandidatas(datos, rutaEnUrl) {
  const porRuta = new Map();
  const sumar = (url, ruta, extra) => {
    const o = { url: texto(url), ruta: texto(ruta) ?? rutaEnUrl(url) };
    if (!o.url && !o.ruta) return;
    const clave = o.ruta ?? o.url;
    const previa = porRuta.get(clave);
    if (previa) previa.refirmada = previa.refirmada || extra.refirmada;
    else porRuta.set(clave, { ...o, ...extra });
  };
  sumar(datos.pdf_apertura_url, datos.pdf_apertura_storage_path, { vigente: true, refirmada: false, atrasada: false });
  for (const v of versionesDe(datos)) {
    sumar(v.pdf_url, v.pdf_storage_path, {
      vigente: false,
      refirmada: v.refirmada === true,
      // Llegó tarde de la cola: se GENERÓ antes que la vigente aunque subiera después.
      atrasada: v.motivo === 'envio_atrasado',
    });
  }
  return [...porRuta.values()];
}

/**
 * @param candidatas con `creado` (ms) las que no están refirmadas
 * @returns {{elegida: ?object, descartadas: object[]}}
 */
function elegirApertura(candidatas, horaCierre) {
  const descartadas = [];
  const validas = [];
  for (const c of candidatas) {
    const posterior = !c.refirmada && horaCierre !== null && c.creado > horaCierre;
    if (c.refirmada || posterior) {
      descartadas.push({ storage_path: c.ruta, refirmada: c.refirmada, posterior_al_cierre: posterior });
    } else {
      validas.push(c);
    }
  }
  const puntuales = validas.filter((c) => !c.atrasada);
  const elegida = (puntuales.length ? puntuales : validas)
    .sort((a, b) => b.creado - a.creado || Number(b.vigente) - Number(a.vigente))[0] ?? null;
  descartadas.sort((a, b) => String(a.storage_path).localeCompare(String(b.storage_path)));
  return { elegida, descartadas };
}

/** Comparable aunque Firestore devuelva las claves en otro orden. */
const huellaDescartadas = (lista) =>
  (Array.isArray(lista) ? lista : [])
    .map((d) => `${d.storage_path}|${!!d.refirmada}|${!!d.posterior_al_cierre}`)
    .sort()
    .join('\n');

/**
 * Lo que, si cambia, deja sin validez una evaluación. La transacción final lo
 * compara antes de enlazar.
 */
function huellaDeFuentes(datos) {
  return JSON.stringify([
    datos.tipo ?? null,
    datos.pdf_url ?? null,
    datos.pdf_apertura_url ?? null,
    datos.pdf_apertura_storage_path ?? null,
    datos.pdf_cierre_url ?? null,
    datos.pdf_cierre_storage_path ?? null,
    versionesDe(datos).map((v) => [v.pdf_url ?? null, v.pdf_storage_path ?? null, v.refirmada === true, v.motivo ?? null]),
    milisegundos(datos.fecha_cierre_servidor),
    milisegundos(datos.fecha_cierre_dispositivo),
  ]);
}

module.exports = {
  texto, milisegundos, horaDelCierre, aperturasCandidatas, elegirApertura, huellaDescartadas, huellaDeFuentes,
};
