// @vitest-environment node
const { PDFDocument, PDFArray, PDFName, degrees } = require('pdf-lib');
const { procesar } = require('../lib/procesar');
const { abrirPdf, unirConSello } = require('../lib/pdf');
const { renglones } = require('../lib/clasificar');
const { TIPOS_PERMISO } = require('../lib/constantes');
const { NOTA } = require('../lib/sello');
const { almacenFalso, dbFalsa, BUCKET, BORRAR } = require('./dobles');
const {
  pdf, soloCierre, completo, recuadro, aperturaConRecuadro, datosGenerales, TITULO,
} = require('./sinteticos');

const ID = 'form1';
const ruta = (nombre) => `pdfs/obra1/user1/${ID}/${nombre}.pdf`;
const TITULOS = [['app anterior', '— PENDIENTE'], ['parche #7', '— EN DOCUMENTO APARTE']];

/** Corre la función sobre un permiso cerrado y devuelve el documento y el unificado. */
async function unificar({ bytesApertura, bytesCierre, tipo = 'permiso_alturas' }) {
  const almacen = almacenFalso();
  const a = almacen.subir(ruta('apertura_1'), bytesApertura);
  const c = almacen.subir(ruta('cierre_2'), bytesCierre ?? await soloCierre());
  const db = dbFalsa({
    [ID]: {
      tipo,
      pdf_url: a.url,
      pdf_apertura_url: a.url,
      pdf_apertura_storage_path: a.ruta,
      pdf_cierre_url: c.url,
      pdf_cierre_storage_path: c.ruta,
    },
  });
  await procesar({ id: ID, db, almacen, bucket: BUCKET, fecha: () => 1, borrar: BORRAR });
  const d = db.datos.get(ID);
  const bytes = almacen.objetos.get(d.pdf_unificado_storage_path)?.bytes;
  return { d, bytes, sello: d.unificacion.sello, db, almacen };
}

const textoDe = async (bytes) => (await abrirPdf(bytes)).paginas
  .map((p) => renglones(p.textos).map((r) => r.texto).join('\n'));

/** Los content streams de cada página, tal como están guardados. */
async function contenidos(bytes) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => {
    const c = doc.context.lookup(p.node.get(PDFName.of('Contents')));
    const streams = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
    return streams.map((s) => Buffer.from(s.getContents()).toString('base64'));
  });
}

/** Abre el PDF, lo altera y lo vuelve a guardar. */
async function alterado(bytes, cambio) {
  const doc = await PDFDocument.load(bytes);
  cambio(doc);
  return Buffer.from(await doc.save());
}

describe('sello puesto', () => {
  it.each(TIPOS_PERMISO.flatMap((t) => TITULOS.map(([app, sufijo]) => [t, app, sufijo])))(
    '%s con el título de la %s',
    async (tipo, _app, sufijo) => {
      const r = await unificar({ tipo, bytesApertura: await aperturaConRecuadro(sufijo) });
      expect(r.d.unificacion.estado).toBe('ok');
      expect(r.sello).toEqual({ estado: 'puesto', pagina: 3, apunta_a: 4, motivo: null });
      const paginas = await textoDe(r.bytes);
      expect(paginas[2]).toContain('CIERRE: VER PÁGINA 4 DE ESTE PDF');
      expect(paginas[2]).toContain(NOTA);
      expect(paginas.filter((p) => p.includes('VER PÁGINA'))).toHaveLength(1);
    },
  );

  it.each([
    ['solo cierre', () => soloCierre(), 2, 1],
    ['extraído de un documento completo', () => completo('V', 4), 5, 1],
    ['de varias páginas', () => pdf([
      datosGenerales('V'), [[690, TITULO], [664, 'Hora de cierre 2 pm']], [[690, 'sigue el cierre']],
    ]), 3, 2],
  ])('X apunta a la primera página del cierre: %s', async (_n, cierre, paginasApertura, paginasCierre) => {
    const r = await unificar({
      bytesApertura: await aperturaConRecuadro('— PENDIENTE', paginasApertura),
      bytesCierre: await cierre(),
    });
    expect(r.sello).toMatchObject({ pagina: paginasApertura, apunta_a: paginasApertura + 1 });
    const paginas = await textoDe(r.bytes);
    expect(paginas).toHaveLength(paginasApertura + paginasCierre);
    expect(paginas[paginasApertura - 1]).toContain(`VER PÁGINA ${paginasApertura + 1} DE`);
    expect(paginas[paginasApertura]).toContain('Hora de cierre 2 pm');
  });

  it('el contenido original de cada página queda igual y la salida es repetible', async () => {
    const a = await aperturaConRecuadro('— EN DOCUMENTO APARTE');
    const c = await soloCierre();
    const r = await unificar({ bytesApertura: a, bytesCierre: c });
    const originales = [...await contenidos(a), ...await contenidos(c)];
    const salida = await contenidos(r.bytes);
    expect(salida).toHaveLength(originales.length);
    originales.forEach((streams, i) => {
      // En la página sellada solo se AGREGAN streams alrededor de los originales.
      if (i === r.sello.pagina - 1) {
        expect(salida[i].slice(1, 1 + streams.length)).toEqual(streams);
        expect(salida[i].length).toBeGreaterThan(streams.length);
      } else {
        expect(salida[i]).toEqual(streams);
      }
    });
    expect((await unificar({ bytesApertura: a, bytesCierre: c })).bytes.equals(r.bytes)).toBe(true);
  });
});

describe('sin sello: se une igual', () => {
  const conUltima = (ultima, antes = 2) => pdf([
    ...Array.from({ length: antes }, () => datosGenerales('A')), ultima,
  ]);
  const base = () => aperturaConRecuadro('— PENDIENTE');

  it.each([
    ['apertura nueva, sin recuadro', 'no_aplica', 'apertura_sin_recuadro',
      () => conUltima([[690, `${TITULO}: SE ANEXA AL FINAL AL CERRAR EL PERMISO`]])],
    ['sin ningún título de cierre', 'omitido', 'sin_recuadro_de_cierre',
      () => conUltima(datosGenerales('A'))],
    ['recuadro junto a las firmas', 'omitido', 'hay_imagenes_ademas_del_logo',
      () => conUltima([...recuadro(), { imagen: 200 }])],
    ['título repetido', 'omitido', 'titulo_repetido',
      () => pdf([recuadro(), datosGenerales('A'), recuadro()])],
    ['recuadro antes de la última página', 'omitido', 'recuadro_no_esta_en_la_ultima_pagina',
      () => pdf([datosGenerales('A'), recuadro(), datosGenerales('A')])],
    ['un campo lleno', 'omitido', 'recuadro_con_datos',
      () => conUltima(recuadro('— PENDIENTE', { valores: [undefined, 'alguien'] }))],
    ['texto junto a la firma', 'omitido', 'recuadro_con_datos',
      () => conUltima(recuadro().map(([y, t]) => [y, t === 'Firma supervisor:' ? `${t} alguien` : t]))],
    ['faltan rótulos', 'omitido', 'rotulos_no_coinciden',
      () => conUltima(recuadro().filter(([, t]) => !t.startsWith('Condición')))],
    ['texto entre la firma y el pie', 'omitido', 'hay_texto_bajo_la_firma',
      () => conUltima([...recuadro(), [300, 'otra sección']])],
    ['no cabe sobre el pie', 'omitido', 'sin_espacio',
      () => conUltima(recuadro('— PENDIENTE', { y: 235 }))],
    ['página rotada', 'omitido', 'pagina_rotada',
      async () => alterado(await base(), (d) => d.getPage(2).setRotation(degrees(90)))],
    ['página que no es carta', 'omitido', 'pagina_no_es_carta',
      async () => alterado(await base(), (d) => d.getPage(2).setSize(595, 842))],
  ])('%s', async (_n, estado, motivo, bytes) => {
    const a = await bytes();
    const r = await unificar({ bytesApertura: a });
    expect(r.d.unificacion.estado).toBe('ok');
    expect(r.sello).toEqual({ estado, pagina: null, apunta_a: null, motivo });
    expect(await contenidos(r.bytes)).toEqual([...await contenidos(a), ...await contenidos(await soloCierre())]);
  });

  it('si el sellado falla por dentro, une sin sello', async () => {
    const a = await abrirPdf(await base());
    const c = await abrirPdf(await soloCierre());
    const r = await unirConSello({ doc: a.doc, paginas: null }, c.doc, [0]);
    expect(r.sello).toMatchObject({ estado: 'omitido', motivo: 'fallo_al_sellar' });
    expect((await PDFDocument.load(r.bytes)).getPageCount()).toBe(4);
  });
});

describe('subidas cortadas', () => {
  const cortado = async () => (await completo('V', 6)).subarray(0, 900);

  it.each(['apertura', 'cierre'])('%s cortada: pdf_ilegible, sin reintento', async (lado) => {
    const bueno = await aperturaConRecuadro('— PENDIENTE');
    const r = await unificar(lado === 'apertura'
      ? { bytesApertura: await cortado() }
      : { bytesApertura: bueno, bytesCierre: await cortado() });
    expect(r.d.unificacion).toMatchObject({ estado: 'revisar', motivo: 'pdf_ilegible', detalle: lado });
    expect(r.d.pdf_unificado_url).toBeUndefined();
  });

  /** Permiso que cerró la app anterior: sin `pdf_cierre_url`. */
  function viejo(bytes) {
    const almacen = almacenFalso();
    const p = almacen.subir(ruta('completo_1'), bytes);
    const db = dbFalsa({ [ID]: { tipo: 'permiso_caliente', pdf_url: p.url, data: { fase_permiso: 'completado' } } });
    const correr = () => procesar({ id: ID, db, almacen, bucket: BUCKET, fecha: () => 1, borrar: BORRAR });
    return { almacen, db, correr };
  }

  it('cierre de la app anterior con el PDF cortado: se marca pdf_ilegible y no se vuelve a leer', async () => {
    const p = viejo(await cortado());
    await p.correr();
    expect(p.db.datos.get(ID).unificacion).toMatchObject({ motivo: 'pdf_ilegible', detalle: 'pdf_url' });
    const lecturas = p.almacen.lecturas.length;
    expect((await p.correr()).razon).toBe('ya_marcado');
    expect(p.almacen.lecturas).toHaveLength(lecturas);
  });

  it('cierre de la app anterior con el PDF sano: cierre_app_anterior, leído una sola vez', async () => {
    const p = viejo(await completo('V', 3));
    await p.correr();
    expect(p.db.datos.get(ID).unificacion.motivo).toBe('cierre_app_anterior');
    const lecturas = p.almacen.lecturas.length;
    expect((await p.correr()).razon).toBe('ya_marcado');
    expect(p.almacen.lecturas).toHaveLength(lecturas);
    expect(p.db.escrituras).toHaveLength(1);
  });
});
