'use strict';

/**
 * Decide qué hacer con un `formularios/{id}`. SOLO LEE (Storage, a través de
 * `almacen`): la función lo aplica después y el script de existentes lo usa tal
 * cual para simular. Los errores transitorios (red, 5xx) se dejan pasar para
 * que la función reintente; los permanentes salen como `revisar`.
 */

const crypto = require('crypto');
const { VERSION_ALGORITMO, TIPOS_PERMISO, MAX_BYTES_ORIGEN, MOTIVOS } = require('./constantes');
const { abrirPdf, unirConSello, PdfIlegible } = require('./pdf');
const { clasificar, COMPLETO, SOLO_CIERRE, AMBIGUO } = require('./clasificar');
const { rutaValida, rutaDeUrl } = require('./rutas');
const {
  texto, limitesDelCierre, aperturasCandidatas, elegirApertura, huellaDescartadas,
} = require('./fuentes');

const sha256 = (datos) => crypto.createHash('sha256').update(datos).digest('hex');
const claveDe = (partes) => sha256(JSON.stringify([...partes, VERSION_ALGORITMO]));

const nada = (razon) => ({ accion: 'nada', razon });

const referencia = (o) => ({ url: o.url, storage_path: o.ruta });

/** ¿`previa` (lo guardado) se calculó con estas mismas fuentes? */
const mismasFuentes = (previa, { apertura, cierre, aperturaVigenteUrl, descartadas }) =>
  (previa.apertura?.url ?? null) === (apertura?.url ?? null) &&
  (previa.cierre?.url ?? null) === (cierre?.url ?? null) &&
  (previa.apertura_vigente_url ?? null) === aperturaVigenteUrl &&
  huellaDescartadas(previa.aperturas_descartadas) === huellaDescartadas(descartadas);

/** `revisar`, salvo que el documento ya lo diga (así no hay bucle). */
function revisar(datos, { motivo, detalle = null, claveRutas, apertura, cierre, descartadas = [] }) {
  const aperturaVigenteUrl = texto(datos.pdf_apertura_url);
  const previa = datos.unificacion;
  if (
    previa &&
    previa.estado === 'revisar' &&
    previa.motivo === motivo &&
    previa.clave_rutas === claveRutas &&
    mismasFuentes(previa, { apertura, cierre, aperturaVigenteUrl, descartadas })
  ) {
    return nada('ya_marcado');
  }
  return {
    accion: 'revisar',
    motivo,
    detalle,
    claveRutas,
    aperturaVigenteUrl,
    descartadas,
    apertura: apertura ? referencia(apertura) : null,
    cierre: cierre ? referencia(cierre) : null,
  };
}

/**
 * El documento tiene un unificado bueno y lo que se ve ahora es posterior: se
 * conserva y solo se anota. Lo ya descartado no se olvida, aunque hoy no se
 * pueda volver a mirar.
 */
function avisar(datos, { aviso, aperturaVigenteUrl, descartadas }) {
  const previa = datos.unificacion;
  const porRuta = new Map(
    [...(previa.aperturas_descartadas ?? []), ...descartadas].map((d) => [d.storage_path, d]),
  );
  const todas = [...porRuta.values()]
    .sort((a, b) => String(a.storage_path).localeCompare(String(b.storage_path)));
  if (
    previa.aviso?.motivo === aviso.motivo &&
    previa.aviso.detalle === aviso.detalle &&
    (previa.apertura_vigente_url ?? null) === aperturaVigenteUrl &&
    huellaDescartadas(previa.aperturas_descartadas) === huellaDescartadas(todas)
  ) {
    return nada('ya_avisado');
  }
  return { accion: 'avisar', aviso, aperturaVigenteUrl, descartadas: todas };
}

/** ¿El PDF guardado en `ruta` existe pero no se puede abrir (subida cortada)? */
async function estaDanado(almacen, ruta, id) {
  if (!rutaValida(ruta, id)) return false;
  const meta = await almacen.metadata(ruta);
  if (!meta || meta.size > MAX_BYTES_ORIGEN) return false;
  const bytes = await almacen.descargar(ruta, meta.generation);
  if (!bytes) return false;
  try {
    await abrirPdf(bytes);
    return false;
  } catch (e) {
    if (!(e instanceof PdfIlegible)) throw e;
    return true;
  }
}

/**
 * @param {object} p
 * @param {string} p.id           id del formulario
 * @param {object} p.datos        documento de Firestore
 * @param {object} p.almacen      `metadata(ruta)` y `descargar(ruta, generation)`
 * @param {string} p.bucket       bucket del proyecto
 * @param {string=} p.hostEmulador solo pruebas
 * @returns plan `{accion: 'nada'|'revisar'|'unir', …}`
 */
async function evaluar({ id, datos, almacen, bucket, hostEmulador }) {
  if (!datos || !TIPOS_PERMISO.includes(datos.tipo)) return nada('no_es_permiso');

  const rutaEnUrl = (url) => rutaDeUrl(url, bucket, hostEmulador);
  const vigente = { url: texto(datos.pdf_apertura_url), ruta: texto(datos.pdf_apertura_storage_path) };
  const cierre = { url: texto(datos.pdf_cierre_url), ruta: texto(datos.pdf_cierre_storage_path) };

  // ── Cerrado sin PDF de cierre: lo cerró la app anterior ──────────────────
  if (!cierre.url) {
    const cerrado = !!datos.fecha_cierre_servidor || datos.data?.fase_permiso === 'completado';
    if (!cerrado) return nada('sin_cierre');
    const rutaPdf = rutaEnUrl(datos.pdf_url);
    const claveRutas = claveDe(['sin_pdf_cierre', rutaPdf, vigente.ruta]);
    const apertura = vigente.url || vigente.ruta ? vigente : null;
    // El archivo solo se abre la primera vez que se ven estas rutas.
    const previa = datos.unificacion;
    const yaDanado = previa?.clave_rutas === claveRutas && previa.motivo === MOTIVOS.PDF_ILEGIBLE;
    const yaVisto = previa?.clave_rutas === claveRutas && previa.motivo === MOTIVOS.CIERRE_APP_ANTERIOR;
    const danado = yaDanado || (!yaVisto && await estaDanado(almacen, rutaPdf, id));
    return revisar(datos, {
      motivo: danado ? MOTIVOS.PDF_ILEGIBLE : MOTIVOS.CIERRE_APP_ANTERIOR,
      detalle: danado ? 'pdf_url' : null,
      claveRutas,
      apertura,
      cierre: null,
    });
  }

  // ── Validación, sin leer Storage todavía ─────────────────────────────────
  const todas = aperturasCandidatas(datos, rutaEnUrl);
  const candidatas = todas.filter((c) => c.ruta !== cierre.ruta);
  const sinGeneraciones = claveDe([todas.map((c) => c.ruta).sort(), cierre.ruta]);
  let elegida = todas.find((c) => c.vigente) ?? null;
  let descartadas = [];
  const aperturaVigenteUrl = vigente.url;

  // Unificado bueno con estas mismas URL: no se retira por lo que pase después.
  // (Marcar su apertura como refirmada sí obliga a rehacerlo.)
  const previa = datos.unificacion;
  const usada = previa?.estado === 'ok' && previa.cierre?.url === cierre.url
    ? todas.find((c) => c.url === previa.apertura?.url && !c.refirmada) ?? null
    : null;
  const conservar = (motivo, detalle) =>
    avisar(datos, { aviso: { motivo, detalle }, aperturaVigenteUrl, descartadas });
  const marca = (motivo, detalle, claveRutas = sinGeneraciones) => (usada
    ? conservar(motivo, detalle)
    : revisar(datos, { motivo, detalle, claveRutas, apertura: elegida, cierre, descartadas }));

  if (!todas.length) return marca(MOTIVOS.FALTA_APERTURA, null);
  if (!rutaValida(cierre.ruta, id)) return marca(MOTIVOS.RUTA_INVALIDA, 'cierre_ruta');
  if (rutaEnUrl(cierre.url) !== cierre.ruta) return marca(MOTIVOS.RUTA_INVALIDA, 'cierre_url');
  const legibles = candidatas.filter((c) => !c.refirmada);
  for (const c of legibles) {
    const nombre = c.vigente ? 'apertura' : 'version_apertura';
    if (!rutaValida(c.ruta, id)) return marca(MOTIVOS.RUTA_INVALIDA, `${nombre}_ruta`);
    if (rutaEnUrl(c.url) !== c.ruta) return marca(MOTIVOS.RUTA_INVALIDA, `${nombre}_url`);
  }
  if (!candidatas.length) return marca(MOTIVOS.FALTA_APERTURA, 'apertura_y_cierre_son_el_mismo');

  // ── Metadatos: cuál es la apertura original y con qué generaciones ───────
  const metaCierre = await almacen.metadata(cierre.ruta);
  if (!metaCierre) return marca(MOTIVOS.ORIGEN_NO_ENCONTRADO, 'cierre');
  Object.assign(cierre, { generation: metaCierre.generation, tamano: metaCierre.size });
  for (const c of legibles) {
    const meta = await almacen.metadata(c.ruta);
    if (!meta) return marca(MOTIVOS.ORIGEN_NO_ENCONTRADO, c.vigente ? 'apertura' : 'version_apertura');
    Object.assign(c, { generation: meta.generation, tamano: meta.size, creado: meta.creado });
  }
  // Un original pisado en su misma ruta ya no es lo que se unió.
  if (usada) {
    if (cierre.generation !== previa.cierre.generation) return conservar('origen_sobrescrito', 'cierre');
    if (usada.generation !== previa.apertura.generation) return conservar('origen_sobrescrito', 'apertura');
  }
  const limites = limitesDelCierre(datos, metaCierre.creado, todas.find((c) => c.vigente)?.ruta);
  ({ elegida, descartadas } = elegirApertura(candidatas, limites));
  if (!elegida) {
    return marca(MOTIVOS.SIN_APERTURA_ORIGINAL, null, claveDe([sinGeneraciones, cierre.generation]));
  }
  const apertura = elegida;
  const claveRutas = claveDe([apertura.ruta, apertura.generation, cierre.ruta, cierre.generation]);

  // `pdf_url` apunta a otra cosa (p. ej. una corrección de la app anterior):
  // puede haber algo más nuevo que lo que se uniría.
  const conocidas = [apertura.ruta, cierre.ruta, todas.find((c) => c.vigente)?.ruta];
  const rutaPdf = rutaEnUrl(datos.pdf_url);
  let ajeno = !!texto(datos.pdf_url) && !conocidas.includes(rutaPdf);
  // Creado después del cierre (un teléfono que solo cambia `pdf_url`): se
  // descarta como una apertura tardía.
  if (ajeno && rutaValida(rutaPdf, id)) {
    const meta = await almacen.metadata(rutaPdf);
    if (meta && limites.tope !== null && meta.creado > limites.tope) {
      ajeno = false;
      if (!descartadas.some((d) => d.storage_path === rutaPdf)) {
        descartadas = [...descartadas, { storage_path: rutaPdf, refirmada: false, posterior_al_cierre: true }]
          .sort((a, b) => a.storage_path.localeCompare(b.storage_path));
      }
    }
  }

  if (
    previa &&
    !previa.aviso &&
    previa.clave_rutas === claveRutas &&
    (previa.motivo === MOTIVOS.PDF_URL_AJENO) === ajeno &&
    mismasFuentes(previa, { apertura, cierre, aperturaVigenteUrl, descartadas })
  ) {
    return nada(previa.estado === 'ok' ? 'ya_unificado' : 'ya_marcado');
  }
  if (ajeno) return marca(MOTIVOS.PDF_URL_AJENO, null, claveRutas);

  const fuentes = { apertura, cierre };
  for (const [nombre, o] of Object.entries(fuentes)) {
    if (o.tamano > MAX_BYTES_ORIGEN) return marca(MOTIVOS.PDF_ILEGIBLE, `${nombre}_supera_25MB`, claveRutas);
  }

  // ── Leer, clasificar y unir ──────────────────────────────────────────────
  for (const [nombre, o] of Object.entries(fuentes)) {
    const bytes = await almacen.descargar(o.ruta, o.generation);
    if (!bytes) return marca(MOTIVOS.ORIGEN_NO_ENCONTRADO, nombre, claveRutas);
    if (bytes.length > MAX_BYTES_ORIGEN) return marca(MOTIVOS.PDF_ILEGIBLE, `${nombre}_supera_25MB`, claveRutas);
    o.bytes = bytes;
    o.sha256 = sha256(bytes);
    try {
      Object.assign(o, await abrirPdf(bytes));
    } catch (e) {
      if (!(e instanceof PdfIlegible)) throw e;
      return marca(MOTIVOS.PDF_ILEGIBLE, nombre, claveRutas);
    }
  }

  if (clasificar(apertura.paginas).traeCierre) {
    return marca(MOTIVOS.FALTA_APERTURA, 'la_apertura_trae_un_cierre', claveRutas);
  }
  const clase = clasificar(cierre.paginas);
  if (clase.clase !== SOLO_CIERRE && clase.clase !== COMPLETO) {
    return marca(MOTIVOS.CIERRE_AMBIGUO, clase.clase === AMBIGUO ? clase.detalle : 'sin_seccion_de_cierre', claveRutas);
  }

  let unido;
  try {
    unido = await unirConSello(apertura, cierre.doc, clase.paginas);
  } catch (e) {
    if (!(e instanceof PdfIlegible)) throw e;
    return marca(MOTIVOS.PDF_ILEGIBLE, 'union', claveRutas);
  }

  const lado = (o) => ({
    url: o.url,
    storage_path: o.ruta,
    generation: o.generation,
    sha256: o.sha256,
    paginas: o.paginas.length,
  });
  return {
    accion: 'unir',
    claveRutas,
    clave: claveDe([apertura.sha256, cierre.sha256]),
    aperturaVigenteUrl,
    aperturaElegida: apertura.vigente ? 'vigente' : 'anterior',
    descartadas,
    sello: unido.sello,
    apertura: lado(apertura),
    cierre: {
      ...lado(cierre),
      es_completo: clase.clase === COMPLETO,
      paginas_usadas: clase.paginas.map((i) => i + 1),
    },
    bytes: { apertura: apertura.bytes, cierre: cierre.bytes, unificado: unido.bytes },
  };
}

module.exports = { evaluar, sha256 };
