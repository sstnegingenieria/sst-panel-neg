'use strict';

/**
 * El sello del PDF unificado (aprobado por el dueño): la apertura trae el
 * recuadro de cierre EN BLANCO y sin esta nota parece un permiso sin cerrar.
 *
 * Se dibuja solo en el unificado, debajo de ese recuadro, y solo si la página es
 * exactamente la que se espera. Ante cualquier duda se une SIN sello: nunca en
 * coordenadas fijas y nunca es motivo de revisión.
 */

const { StandardFonts, rgb } = require('pdf-lib');
const { renglones, TITULO } = require('./clasificar');

const ROTULOS = ['Hora de cierre', 'Supervisor de cierre', 'Condición final', 'Observaciones'];
const FIRMA = 'Firma supervisor:';
const NOTA = 'Nota agregada al unir los dos documentos. No hace parte del permiso firmado; '
  + 'el original se conserva sin cambios.';

const CARTA = [612, 792];
const ALTO_ENCABEZADO = 82;
const ALTO_PIE = 40;
// Caja: x y ancho dentro de los márgenes de 20 pt; el borde superior queda 42 pt
// bajo la línea base de "Firma supervisor:" (libra la casilla de firma).
const CAJA = { x: 20, ancho: 572, alto: 46, bajoLaFirma: 42 };
const VERDE = rgb(0x4f / 255, 0x73 / 255, 0x30 / 255); // #4F7330

const resultado = (estado, motivo, extra = {}) => ({ estado, pagina: null, apunta_a: null, motivo, ...extra });
const omitido = (motivo) => ({ sello: resultado('omitido', motivo) });

const esTituloEnBlanco = (texto) => texto.startsWith(TITULO) && /(PENDIENTE|EN DOCUMENTO APARTE)$/.test(texto);

/**
 * @param {Array<{textos:object[], imagenes:object[]}>} paginas  de la apertura
 * @param {import('pdf-lib').PDFDocument} doc                    la apertura
 * @returns `{sello, lineaFirma?}`; `lineaFirma` solo si el sello se pone.
 */
function planearSello(paginas, doc) {
  const filas = paginas.map((p) => renglones(p.textos));
  const titulos = [];
  filas.forEach((f, pagina) => {
    f.forEach((r, fila) => { if (esTituloEnBlanco(r.texto)) titulos.push({ pagina, fila }); });
  });

  if (!titulos.length) {
    // Apertura nueva: solo anuncia que el cierre se anexa; no hay recuadro.
    const todo = filas.flat().map((r) => r.texto).join(' ');
    return todo.includes(`${TITULO}: SE ANEXA AL FINAL`)
      ? { sello: resultado('no_aplica', 'apertura_sin_recuadro') }
      : omitido('sin_recuadro_de_cierre');
  }
  if (titulos.length > 1) return omitido('titulo_repetido');

  const [{ pagina, fila }] = titulos;
  if (pagina !== paginas.length - 1) return omitido('recuadro_no_esta_en_la_ultima_pagina');

  const hoja = doc.getPage(pagina);
  if (hoja.getRotation().angle % 360 !== 0) return omitido('pagina_rotada');
  const cajas = [hoja.getMediaBox(), hoja.getCropBox()];
  const esCarta = cajas.every((c) => c.x === 0 && c.y === 0
    && Math.abs(c.width - CARTA[0]) < 1 && Math.abs(c.height - CARTA[1]) < 1);
  if (!esCarta) return omitido('pagina_no_es_carta');

  const { imagenes } = paginas[pagina];
  if (imagenes.length > 1 || imagenes.some((i) => i.y < CARTA[1] - ALTO_ENCABEZADO)) {
    return omitido('hay_imagenes_ademas_del_logo');
  }

  // Del título hacia abajo (sin el pie): los 4 rótulos vacíos y la firma.
  const debajo = filas[pagina].slice(fila + 1).filter((r) => r.y > ALTO_PIE);
  for (const [i, rotulo] of ROTULOS.entries()) {
    const texto = debajo[i]?.texto;
    if (!texto?.startsWith(rotulo)) return omitido('rotulos_no_coinciden');
    // La app deja el valor vacío como "_ _ _ _".
    if (!/^[_\s]*$/.test(texto.slice(rotulo.length))) return omitido('recuadro_con_datos');
  }
  const firma = debajo[ROTULOS.length];
  if (!firma?.texto.startsWith(FIRMA)) return omitido('rotulos_no_coinciden');
  if (firma.texto !== FIRMA) return omitido('recuadro_con_datos');
  if (debajo.length > ROTULOS.length + 1) return omitido('hay_texto_bajo_la_firma');
  if (firma.y - CAJA.bajoLaFirma - CAJA.alto <= ALTO_PIE) return omitido('sin_espacio');

  return {
    sello: resultado('puesto', null, { pagina: pagina + 1, apunta_a: paginas.length + 1 }),
    lineaFirma: firma.y,
  };
}

/** Dibuja el sello que `planearSello` dio por bueno en el documento unido. */
async function dibujarSello(salida, { sello, lineaFirma }) {
  const negrita = await salida.embedFont(StandardFonts.HelveticaBold);
  const normal = await salida.embedFont(StandardFonts.Helvetica);
  const hoja = salida.getPage(sello.pagina - 1);
  const arriba = lineaFirma - CAJA.bajoLaFirma;
  hoja.drawRectangle({
    x: CAJA.x, y: arriba - CAJA.alto, width: CAJA.ancho, height: CAJA.alto,
    borderColor: VERDE, borderWidth: 1.2,
  });
  const centrado = (texto, font, size, y) => hoja.drawText(texto, {
    x: CAJA.x + (CAJA.ancho - font.widthOfTextAtSize(texto, size)) / 2, y, size, font, color: VERDE,
  });
  centrado(`CIERRE: VER PÁGINA ${sello.apunta_a} DE ESTE PDF`, negrita, 13, arriba - 20);
  centrado(NOTA, normal, 8, arriba - 36);
}

module.exports = { planearSello, dibujarSello, NOTA, CAJA };
