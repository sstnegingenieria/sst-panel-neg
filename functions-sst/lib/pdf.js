'use strict';

const { PDFDocument } = require('pdf-lib');
const { paginasConTexto } = require('./pdfTexto');

const MAX_PAGINAS = 300;

/** El archivo no sirve como PDF. Error PERMANENTE: reintentar no lo arregla. */
class PdfIlegible extends Error {}

/** Abre el PDF y extrae su texto. Lanza [PdfIlegible]. */
async function abrirPdf(bytes) {
  try {
    if (Buffer.from(bytes.subarray(0, 1024)).indexOf('%PDF-') < 0) throw new Error('sin cabecera %PDF');
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const total = doc.getPageCount();
    if (total < 1 || total > MAX_PAGINAS) throw new Error(`paginas: ${total}`);
    return { doc, paginas: paginasConTexto(doc) };
  } catch (e) {
    throw new PdfIlegible(e.message);
  }
}

/**
 * Apertura completa + las páginas `indicesCierre` del cierre, copiadas tal cual
 * (sin re-dibujar nada). Sin fechas de creación: las mismas entradas dan los
 * mismos bytes.
 */
async function unir(docApertura, docCierre, indicesCierre) {
  try {
    const salida = await PDFDocument.create({ updateMetadata: false });
    for (const [origen, indices] of [
      [docApertura, docApertura.getPageIndices()],
      [docCierre, indicesCierre],
    ]) {
      const copiadas = await salida.copyPages(origen, indices);
      copiadas.forEach((p) => salida.addPage(p));
    }
    return Buffer.from(await salida.save({ updateFieldAppearances: false }));
  } catch (e) {
    throw new PdfIlegible(e.message);
  }
}

module.exports = { abrirPdf, unir, PdfIlegible };
