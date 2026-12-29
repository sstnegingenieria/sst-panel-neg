'use strict';

const { PDFDocument } = require('pdf-lib');
const { paginasConTexto } = require('./pdfTexto');
const { planearSello, dibujarSello } = require('./sello');

const MAX_PAGINAS = 300;

/** El archivo no sirve como PDF. Error PERMANENTE: reintentar no lo arregla. */
class PdfIlegible extends Error {}

/** Abre el PDF y extrae su texto. Lanza [PdfIlegible]. */
async function abrirPdf(bytes) {
  try {
    if (Buffer.from(bytes.subarray(0, 1024)).indexOf('%PDF-') < 0) throw new Error('sin cabecera %PDF');
    // Una subida cortada puede abrir "bien" y perder páginas: sin el final del
    // archivo no se usa.
    if (Buffer.from(bytes.subarray(-2048)).indexOf('%%EOF') < 0) throw new Error('archivo cortado');
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const total = doc.getPageCount();
    if (total < 1 || total > MAX_PAGINAS) throw new Error(`paginas: ${total}`);
    return { doc, paginas: paginasConTexto(doc) };
  } catch (e) {
    throw new PdfIlegible(e.message);
  }
}

async function juntar(docApertura, docCierre, indicesCierre) {
  const salida = await PDFDocument.create({ updateMetadata: false });
  for (const [origen, indices] of [
    [docApertura, docApertura.getPageIndices()],
    [docCierre, indicesCierre],
  ]) {
    const copiadas = await salida.copyPages(origen, indices);
    copiadas.forEach((p) => salida.addPage(p));
  }
  return salida;
}

const guardar = async (doc) => Buffer.from(await doc.save({ updateFieldAppearances: false }));

/**
 * Apertura completa + las páginas `indicesCierre` del cierre, copiadas tal cual
 * (sin re-dibujar nada). Sin fechas de creación: las mismas entradas dan los
 * mismos bytes.
 */
async function unir(docApertura, docCierre, indicesCierre) {
  try {
    return await guardar(await juntar(docApertura, docCierre, indicesCierre));
  } catch (e) {
    throw new PdfIlegible(e.message);
  }
}

/**
 * [unir] más el sello, si la apertura lo admite. Un fallo del sello nunca impide
 * la unión.
 * @returns {{bytes: Buffer, sello: object}}
 */
async function unirConSello(apertura, docCierre, indicesCierre) {
  let plan;
  try {
    plan = planearSello(apertura.paginas, apertura.doc);
    if (plan.sello.estado === 'puesto') {
      const salida = await juntar(apertura.doc, docCierre, indicesCierre);
      await dibujarSello(salida, plan);
      return { bytes: await guardar(salida), sello: plan.sello };
    }
  } catch {
    plan = { sello: { estado: 'omitido', pagina: null, apunta_a: null, motivo: 'fallo_al_sellar' } };
  }
  return { bytes: await unir(apertura.doc, docCierre, indicesCierre), sello: plan.sello };
}

module.exports = { abrirPdf, unir, unirConSello, PdfIlegible };
