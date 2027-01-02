// @vitest-environment node
const { PDFDocument } = require('pdf-lib');
const { abrirPdf, unir, PdfIlegible } = require('../lib/pdf');
const { clasificar } = require('../lib/clasificar');
const { rutaValida, rutaDeUrl, urlDeDescarga } = require('../lib/rutas');
const { pdf, apertura, soloCierre, completo, TITULO } = require('./sinteticos');

const clase = async (bytes) => clasificar((await abrirPdf(bytes)).paginas);

describe('clasificar el cierre por contenido', () => {
  it('parche #7: solo cierre', async () => {
    const c = await clase(await soloCierre());
    expect(c.clase).toBe('solo_cierre');
    expect(c.paginas).toEqual([0]);
  });

  it('app anterior: documento completo, desde la página del título', async () => {
    const c = await clase(await completo('V', 4));
    expect(c.clase).toBe('completo');
    expect(c.paginas).toEqual([3]);
  });

  it('si la sección de cierre desborda, anexa hasta el final', async () => {
    const c = await clase(await pdf([[[690, 'datos']], [[690, TITULO]], [[690, 'firma']]]));
    expect(c.paginas).toEqual([1, 2]);
  });

  it.each(['— PENDIENTE', '— EN DOCUMENTO APARTE'])('la apertura (%s) no es un cierre', async (sufijo) => {
    const c = await clase(await apertura('A', sufijo));
    expect(c.clase).toBe('sin_cierre');
    expect(c.traeCierre).toBe(false);
  });

  it.each([
    ['en un renglón', [[[690, `${TITULO}: SE ANEXA AL FINAL AL CERRAR EL PERMISO`]]]],
    ['partido en dos', [[[690, `${TITULO}: SE ANEXA AL FINAL AL`], [676, 'CERRAR EL PERMISO']]]],
    ['partido tras los dos puntos', [[[690, `${TITULO}:`], [676, 'SE ANEXA AL FINAL AL CERRAR EL PERMISO']]]],
    // La apertura nueva lleva solo el título: sin tabla ni casilla de firma.
    ['solo el título, bajo el resto del permiso', [[[690, 'fila del permiso'], [120, `${TITULO}: SE ANEXA AL FINAL AL CERRAR EL PERMISO`]]]],
  ])('el título nuevo de la apertura (%s) tampoco es un cierre', async (_n, ultima) => {
    const c = await clase(await pdf([[[690, 'datos']], ...ultima]));
    expect(c.clase).toBe('sin_cierre');
    expect(c.traeCierre).toBe(false);
  });

  it.each([
    ['texto encima del título', [[[690, 'datos']], [[690, 'fila del permiso'], [640, TITULO]]], 'titulo_comparte_pagina'],
    ['imagen encima del título', [[[690, 'datos']], [{ imagen: 620 }, [580, TITULO]]], 'titulo_comparte_pagina'],
    ['título en la primera página', [[[690, TITULO]]], 'titulo_en_primera_pagina'],
    ['título en dos páginas', [[[690, 'datos']], [[690, TITULO]], [[690, TITULO]]], 'titulo_en_varias_paginas'],
    ['la frase fuera de lugar', [[[690, 'datos']], [[690, 'constan en el documento de apertura']]], 'frase_de_apertura_fuera_de_lugar'],
  ])('ambiguo: %s', async (_nombre, paginas, detalle) => {
    const c = await clase(await pdf(paginas));
    expect(c.clase).toBe('ambiguo');
    expect(c.detalle).toBe(detalle);
  });

  it('algo que no es un PDF es ilegible', async () => {
    await expect(abrirPdf(Buffer.from('<html>no</html>'))).rejects.toBeInstanceOf(PdfIlegible);
    await expect(abrirPdf(Buffer.from('%PDF-1.7 basura'))).rejects.toBeInstanceOf(PdfIlegible);
  });
});

describe('unir', () => {
  it('apertura completa + páginas del cierre, con los mismos bytes cada vez', async () => {
    const a = await abrirPdf(await apertura('A', '— PENDIENTE', 5));
    const c = await abrirPdf(await completo('V', 4));
    const u = await unir(a.doc, c.doc, clasificar(c.paginas).paginas);
    expect((await PDFDocument.load(u)).getPageCount()).toBe(6);
    const texto = (await abrirPdf(u)).paginas.map((p) => p.textos.map((t) => t.texto).join(' '));
    expect(texto[0]).toContain('apertura A Página 1 de 5');
    expect(texto[5]).toContain('completo V Página 4 de 4');
    expect((await unir(a.doc, c.doc, [3])).equals(u)).toBe(true);
  });
});

describe('rutas', () => {
  const id = 'form1';
  it('acepta solo los PDF del propio formulario', () => {
    expect(rutaValida('pdfs/obra/usuario/form1/permiso_alturas_123.pdf', id)).toBe(true);
    for (const mala of [
      'pdfs/obra/usuario/otro/x.pdf',
      'pdfs/obra/usuario/form1/x.png',
      'pdfs/obra/usuario/form1/sub/x.pdf',
      'pdfs/obra/../form1/x.pdf',
      'documentos/usuario/form1/x.pdf',
      'permisos_unificados/form1/k/unificado.pdf',
      'pdfs//usuario/form1/x.pdf',
      '',
      null,
    ]) expect(rutaValida(mala, id), String(mala)).toBe(false);
  });

  it('lee la ruta de la URL solo si es del bucket del proyecto', () => {
    const ruta = 'pdfs/o/u/form1/a b.pdf';
    const url = urlDeDescarga('cubo', ruta, 'tk');
    expect(rutaDeUrl(url, 'cubo')).toBe(ruta);
    expect(rutaDeUrl(url, 'otro')).toBeNull();
    expect(rutaDeUrl(url.replace('firebasestorage.googleapis.com', 'malo.test'), 'cubo')).toBeNull();
    expect(rutaDeUrl(url.replace('https:', 'http:'), 'cubo')).toBeNull();
    expect(rutaDeUrl('no es url', 'cubo')).toBeNull();
    const emulada = urlDeDescarga('cubo', ruta, 'tk', '127.0.0.1:9199');
    expect(rutaDeUrl(emulada, 'cubo')).toBeNull();
    expect(rutaDeUrl(emulada, 'cubo', '127.0.0.1:9199')).toBe(ruta);
  });
});
