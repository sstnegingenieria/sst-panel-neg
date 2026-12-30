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
  texto, limitesDelCierre, aperturasCandidatas, esPosterior, elegirApertura, huellaDescartadas,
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

const porRutaDescartada = (a, b) => String(a.storage_path).localeCompare(String(b.storage_path));

/** Lo ya descartado no se olvida: que hoy no se vea no lo devuelve. */
const sumarDescartadas = (previas, nuevas) =>
  [...new Map([...(previas ?? []), ...nuevas].map((d) => [d.storage_path, d])).values()]
    .sort(porRutaDescartada);

/**
 * El documento tiene un unificado bueno y lo que se ve ahora es posterior: se
 * conserva y solo se anota.
 */
function avisar(datos, { aviso, aperturaVigenteUrl, descartadas }) {
  const previa = datos.unificacion;
  const todas = sumarDescartadas(previa.aperturas_descartadas, descartadas);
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
    // Un unificado bueno no se retira porque el documento deje de traer el cierre.
    if (datos.unificacion?.estado === 'ok') {
      return avisar(datos, {
        aviso: { motivo: 'falta_cierre', detalle: null }, aperturaVigenteUrl: vigente.url, descartadas: [],
      });
    }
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

  // Unificado bueno con este mismo cierre: su apertura no se cambia ni se retira
  // por lo que pase después. Solo marcarla como refirmada obliga a rehacerlo, y
  // solo una vigente NUEVA que sirva la reemplaza.
  const previa = datos.unificacion;
  let usada = null;
  if (previa?.estado === 'ok' && previa.cierre?.url === cierre.url && previa.apertura?.url) {
    const { url, storage_path: ruta } = previa.apertura;
    const enDocumento = todas.find((c) => c.url === url || c.ruta === ruta);
    // Aunque la hayan quitado de `versiones_apertura`, sigue siendo la que se unió.
    if (!enDocumento?.refirmada) {
      usada = enDocumento ?? { url, ruta, vigente: false, refirmada: false, relegada: false };
    }
  }
  // La última vigente que de verdad se juzgó. `apertura_vigente_url` no sirve:
  // un aviso la actualiza aunque la nueva no se haya podido usar ni descartar.
  const mismaVigente = !!usada && (previa.apertura_juzgada_url ?? null) === vigente.url;
  const conservar = (motivo, detalle) =>
    avisar(datos, { aviso: { motivo, detalle }, aperturaVigenteUrl, descartadas });
  const marca = (motivo, detalle, claveRutas = sinGeneraciones) => (usada
    ? conservar(motivo, detalle)
    : revisar(datos, { motivo, detalle, claveRutas, apertura: elegida, cierre, descartadas }));

  // ── Primero la vigente, sin leer Storage todavía ─────────────────────────
  if (!usada && !todas.length) return marca(MOTIVOS.FALTA_APERTURA, null);
  if (!rutaValida(cierre.ruta, id)) return marca(MOTIVOS.RUTA_INVALIDA, 'cierre_ruta');
  if (rutaEnUrl(cierre.url) !== cierre.ruta) return marca(MOTIVOS.RUTA_INVALIDA, 'cierre_url');
  const principal = candidatas.find((c) => c.vigente) ?? null;
  // Con un ok y la misma vigente no se la vuelve a juzgar: manda la ya usada.
  const juzgar = !!principal && !principal.refirmada && !mismaVigente;
  if (juzgar) {
    if (!rutaValida(principal.ruta, id)) return marca(MOTIVOS.RUTA_INVALIDA, 'apertura_ruta');
    if (rutaEnUrl(principal.url) !== principal.ruta) return marca(MOTIVOS.RUTA_INVALIDA, 'apertura_url');
  }
  if (!usada && !candidatas.length) return marca(MOTIVOS.FALTA_APERTURA, 'apertura_y_cierre_son_el_mismo');

  // ── Metadatos: cuál es la apertura original y con qué generaciones ───────
  const metaCierre = await almacen.metadata(cierre.ruta);
  if (!metaCierre) return marca(MOTIVOS.ORIGEN_NO_ENCONTRADO, 'cierre');
  Object.assign(cierre, { generation: metaCierre.generation, tamano: metaCierre.size });
  // Un original pisado en su misma ruta ya no es lo que se unió.
  if (usada && cierre.generation !== previa.cierre.generation) return conservar('origen_sobrescrito', 'cierre');
  const leer = async (c) => {
    const meta = await almacen.metadata(c.ruta);
    if (meta) Object.assign(c, { generation: meta.generation, tamano: meta.size, creado: meta.creado });
    return !!meta;
  };
  const limites = limitesDelCierre(datos, metaCierre.creado, todas.find((c) => c.vigente)?.ruta);
  if (juzgar && !(await leer(principal))) return marca(MOTIVOS.ORIGEN_NO_ENCONTRADO, 'apertura');
  const vigenteSirve = juzgar && !esPosterior(principal, limites);
  const conservada = vigenteSirve ? null : usada;
  if (conservada) {
    const nombre = conservada.vigente ? 'apertura' : 'version_apertura';
    if (!rutaValida(conservada.ruta, id)) return marca(MOTIVOS.RUTA_INVALIDA, `${nombre}_ruta`);
    if (!(await leer(conservada))) return marca(MOTIVOS.ORIGEN_NO_ENCONTRADO, nombre);
    if (conservada.generation !== previa.apertura.generation) return conservar('origen_sobrescrito', 'apertura');
  }

  // Las demás solo hacen falta para ELEGIR cuando ni la vigente ni la ya usada
  // sirven. Si alguna sirve, son solo registro: una inservible no la bloquea.
  const hayQueElegir = !vigenteSirve && !conservada;
  const legibles = [];
  for (const c of candidatas) {
    if (c === conservada) continue;
    if (c.refirmada || (juzgar && c === principal)) {
      legibles.push(c);
      continue;
    }
    const nombre = c.vigente ? 'apertura' : 'version_apertura';
    const enSuSitio = rutaValida(c.ruta, id);
    if (!enSuSitio || rutaEnUrl(c.url) !== c.ruta) {
      if (hayQueElegir) return marca(MOTIVOS.RUTA_INVALIDA, `${nombre}_${enSuSitio ? 'url' : 'ruta'}`);
    } else if (await leer(c)) {
      legibles.push(c);
    } else if (hayQueElegir) {
      return marca(MOTIVOS.ORIGEN_NO_ENCONTRADO, nombre);
    }
  }
  const porReglas = elegirApertura(legibles, limites);
  if (conservada) {
    elegida = conservada;
    descartadas = sumarDescartadas(previa.aperturas_descartadas, porReglas.descartadas)
      .filter((d) => d.storage_path !== conservada.ruta);
  } else {
    ({ elegida, descartadas } = porReglas);
  }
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
          .sort(porRutaDescartada);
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
