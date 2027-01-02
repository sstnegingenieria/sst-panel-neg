'use strict';

/**
 * De dónde sale cada lado. REGLA DEL DUEÑO: se unifica con la apertura
 * ORIGINAL, nunca con una refirmada después del cierre.
 *
 * Candidatas = `pdf_apertura_url` actual + `versiones_apertura`. Se descartan
 * las marcadas `refirmada: true` y las posteriores al cierre. La vigente, si no
 * se descarta, se usa SIEMPRE (una corrección hecha antes de cerrar vale); solo
 * si no vale se busca en las versiones.
 *
 * "Posterior al cierre" compara relojes iguales entre sí: la creación en Storage
 * contra el tope del servidor, y la hora del teléfono con que se generó la
 * apertura contra la del teléfono que cerró. Nunca se cruzan: apertura y cierre
 * pueden subir juntos, horas después, desde la cola sin conexión.
 *
 * Los campos del documento los escribe el teléfono: son un indicio, no una
 * prueba. Lo único que no puede tocar es la hora de Storage y `unificacion`.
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

const HOLGURA_MARCA_MS = 5 * 60 * 1000;

/** La hora del teléfono al SUBIR el archivo: la app la pone en el nombre. */
function subidaSegunTelefono(ruta) {
  const m = /_(\d{13})\.pdf$/.exec(ruta || '');
  return m ? Number(m[1]) : null;
}

/**
 * Hasta cuándo puede haberse subido una apertura. `fecha_cierre_servidor` la
 * puede escribir el dueño del formulario: nunca estira el tope más allá de la
 * creación del PDF de cierre, que la pone Storage.
 */
function limitesDelCierre(datos, creadoCierre, rutaVigente) {
  const horas = [milisegundos(datos.fecha_cierre_servidor), creadoCierre].filter((h) => h !== null);
  const generada = milisegundos(datos.pdf_apertura_generada_en);
  const cerrado = milisegundos(datos.fecha_cierre_dispositivo);
  // Un archivo no se sube antes de generarse: si la marca es posterior a la
  // subida de la vigente, quedó de otro PDF (p. ej. al restaurar el original).
  const subida = subidaSegunTelefono(rutaVigente);
  const marcaPropia = generada !== null && (subida === null || generada <= subida + HOLGURA_MARCA_MS);
  return {
    cerrado,
    tope: horas.length ? Math.min(...horas) : null,
    // La vigente se generó en un teléfono después de cerrarse el permiso.
    vigenteGeneradaDespues: marcaPropia && cerrado !== null && generada > cerrado,
  };
}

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
  sumar(datos.pdf_apertura_url, datos.pdf_apertura_storage_path, { vigente: true, refirmada: false, relegada: false });
  for (const v of versionesDe(datos)) {
    sumar(v.pdf_url, v.pdf_storage_path, {
      vigente: false,
      refirmada: v.refirmada === true,
      // Envíos que la app no puso como vigente: atrasado desde la cola o repetido.
      relegada: v.motivo === 'envio_atrasado' || v.motivo === 'envio_repetido',
    });
  }
  return [...porRuta.values()];
}

/**
 * ¿`c` es posterior al cierre? Si la vigente se generó después, puede que las
 * versiones también (dos correcciones seguidas): una versión solo vale si la
 * hora de su nombre demuestra que se subió antes de cerrar.
 */
function esPosterior(c, { tope, cerrado, vigenteGeneradaDespues }) {
  if (tope !== null && c.creado > tope) return true;
  if (!vigenteGeneradaDespues) return false;
  if (c.vigente) return true;
  const subida = subidaSegunTelefono(c.ruta);
  return subida === null || subida > cerrado;
}

/**
 * @param candidatas con `creado` (ms) las que no están refirmadas
 * @returns {{elegida: ?object, descartadas: object[]}}
 */
function elegirApertura(candidatas, limites) {
  const descartadas = [];
  const validas = [];
  for (const c of candidatas) {
    const posterior = !c.refirmada && esPosterior(c, limites);
    if (c.refirmada || posterior) {
      descartadas.push({ storage_path: c.ruta, refirmada: c.refirmada, posterior_al_cierre: posterior });
    } else {
      validas.push(c);
    }
  }
  const orden = (a, b) => Number(b.vigente) - Number(a.vigente)
    || Number(a.relegada) - Number(b.relegada)
    || b.creado - a.creado;
  const elegida = validas.sort(orden)[0] ?? null;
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
    milisegundos(datos.pdf_apertura_generada_en),
  ]);
}

module.exports = {
  texto, milisegundos, limitesDelCierre, aperturasCandidatas, esPosterior, elegirApertura,
  huellaDescartadas, huellaDeFuentes,
};
