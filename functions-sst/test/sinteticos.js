'use strict';

/**
 * PDF SINTÉTICOS con la estructura de los de la app (encabezado oficial arriba,
 * pie abajo, sección de cierre). Ningún dato real: nunca se commitea un PDF.
 */

const { PDFDocument, StandardFonts } = require('pdf-lib');

const TITULO = 'CIERRE DEL PERMISO DE TRABAJO';
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Cada página es una lista de `[y, texto]` (cuerpo, por debajo de 704) o
 * `{imagen: y}`. El encabezado y el pie se dibujan solos.
 */
async function pdf(paginas, marca = 'sintetico') {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const fuente = await doc.embedFont(StandardFonts.Helvetica);
  const png = await doc.embedPng(PNG_1X1);
  paginas.forEach((cuerpo, i) => {
    const p = doc.addPage([612, 792]);
    const escribir = (y, t, x = 40) => p.drawText(t, { x, y, size: 9, font: fuente });
    escribir(755, 'NEG INGENIERIA');
    escribir(722, 'PERMISO DE TRABAJO');
    p.drawImage(png, { x: 500, y: 729, width: 40, height: 30 }); // logo
    for (const item of cuerpo) {
      if (Array.isArray(item)) escribir(item[0], item[1]);
      else p.drawImage(png, { x: 40, y: item.imagen, width: 100, height: 60 });
    }
    escribir(22, `${marca} Página ${i + 1} de ${paginas.length}`);
  });
  return Buffer.from(await doc.save());
}

const datosGenerales = (marca) => [[693, 'Responsable sintético'], [676, `Actividad ${marca}`]];

/** Apertura de la app: la sección de cierre vacía, con su sufijo. */
const apertura = (marca = 'A', sufijo = '— EN DOCUMENTO APARTE', paginas = 3) =>
  pdf([
    ...Array.from({ length: paginas - 1 }, () => datosGenerales(marca)),
    [[690, `${TITULO} ${sufijo}`], [663, 'Hora de cierre']],
  ], `apertura ${marca}`);

/** Cierre del parche #7: una página con la referencia a la apertura. */
const soloCierre = (marca = 'C') =>
  pdf([[
    [693, 'Documento Cierre del permiso PTR-001'],
    [624, 'Apertura La apertura y sus firmas constan en el documento de'],
    [612, 'apertura de este mismo permiso.'],
    [594, TITULO],
    [570, `Hora de cierre 2 pm ${marca}`],
  ]], `cierre ${marca}`);

/** Documento completo de la app anterior: el permiso y la página de cierre. */
const completo = (marca = 'V', paginas = 4) =>
  pdf([
    ...Array.from({ length: paginas - 1 }, () => datosGenerales(marca)),
    [[690, TITULO], [664, 'Hora de cierre 2 pm']],
  ], `completo ${marca}`);

const VACIO = '_ _ _ _ _ _ _ _ _ _ _';
const ROTULOS = ['Hora de cierre', 'Supervisor de cierre', 'Condición final', 'Observaciones'];

/** El recuadro de cierre en blanco, con la disposición que dibuja la app. */
const recuadro = (sufijo = '— EN DOCUMENTO APARTE', { y = 690, valores = [] } = {}) => [
  [y, `${TITULO} ${sufijo}`],
  ...ROTULOS.map((r, i) => [y - 27 - i * 17.5, `${r} ${valores[i] ?? VACIO}`]),
  [y - 114, 'Firma supervisor:'],
];

/** Apertura de la app con su recuadro solo en la última página. */
const aperturaConRecuadro = (sufijo, paginas = 3, marca = 'A') =>
  pdf([
    ...Array.from({ length: paginas - 1 }, () => datosGenerales(marca)),
    recuadro(sufijo),
  ], `apertura ${marca}`);

module.exports = {
  pdf, apertura, soloCierre, completo, recuadro, aperturaConRecuadro, datosGenerales, TITULO,
};
