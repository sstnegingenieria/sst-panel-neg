'use strict';

/**
 * Qué trae un PDF de permiso, mirando SU CONTENIDO (no el nombre del archivo ni
 * `app_patch_cierre`: un cierre viejo puede salir de la cola sin conexión con la
 * app nueva, con el permiso entero adentro).
 *
 * Formatos de la app (`pdf_service.dart`):
 *  - Cierre del parche #7 (`generarCierrePermiso`): la primera página lleva
 *    "Documento: Cierre del permiso …" y "La apertura y sus firmas constan en
 *    el documento de apertura de este mismo permiso."
 *  - Documento completo (app anterior): el permiso entero y, en una página
 *    aparte, la sección "CIERRE DEL PERMISO DE TRABAJO".
 *  - Apertura: la misma sección, pero titulada "… — PENDIENTE" (app anterior) o
 *    "… — EN DOCUMENTO APARTE" (parche #7). Eso NO es un cierre.
 */

const TITULO = 'CIERRE DEL PERMISO DE TRABAJO';
// Encabezado oficial: margen de 20 pt + caja de 62 pt, repetido en cada página.
const ALTO_ENCABEZADO = 82;
// Debajo de esta altura solo está el pie ("Página X de Y").
const ALTO_PIE = 40;

const SOLO_CIERRE = 'solo_cierre';
const COMPLETO = 'completo';
const SIN_CIERRE = 'sin_cierre';
const AMBIGUO = 'ambiguo';

const colapsar = (s) => s.replace(/\s+/g, ' ').trim();
const plano = (s) => colapsar(s.normalize('NFD').replace(/[̀-ͯ]/g, '')).toLowerCase();

/** Agrupa los fragmentos en renglones, de arriba hacia abajo. */
function renglones(textos) {
  const orden = [...textos].sort((a, b) => b.y - a.y || a.x - b.x);
  const filas = [];
  for (const t of orden) {
    const fila = filas[filas.length - 1];
    if (fila && Math.abs(fila.y - t.y) <= 2) fila.partes.push(t);
    else filas.push({ y: t.y, partes: [t] });
  }
  return filas.map((f) => ({
    y: f.y,
    texto: colapsar(f.partes.sort((a, b) => a.x - b.x).map((p) => p.texto).join(' ')),
  }));
}

/** ¿Algo del cuerpo (texto o imagen) queda por encima del título? */
function hayContenidoEncima(pagina, filas, yTitulo) {
  const techo = pagina.alto - ALTO_ENCABEZADO;
  const texto = filas.some((f) => f.y > yTitulo + 3 && f.y < techo && f.y > ALTO_PIE);
  const imagen = pagina.imagenes.some((i) => i.y < techo && i.y + i.alto > yTitulo + 3);
  return texto || imagen;
}

/**
 * @param {Array<{alto:number, textos:object[], imagenes:object[]}>} paginas
 * @returns {{clase:string, paginas:number[], detalle:?string, traeCierre:boolean}}
 *   `paginas` son los índices (desde 0) que aportan el cierre.
 */
function clasificar(paginas) {
  const filas = paginas.map((p) => renglones(p.textos));
  const planas = filas.map((f) => plano(f.map((r) => r.texto).join(' ')));
  const conFrase = planas
    .map((t, i) => (t.includes('constan en el documento de apertura') ? i : -1))
    .filter((i) => i >= 0);
  const conTitulo = [];
  filas.forEach((f, i) => {
    const r = f.find((x) => x.texto === TITULO);
    if (r) conTitulo.push({ i, y: r.y });
  });

  const resultado = (clase, pags, detalle, traeCierre) => ({ clase, paginas: pags, detalle, traeCierre });

  if (conFrase.length) {
    if (conFrase[0] === 0 && planas[0].includes('cierre del permiso')) {
      return resultado(SOLO_CIERRE, paginas.map((_, i) => i), null, true);
    }
    return resultado(AMBIGUO, [], 'frase_de_apertura_fuera_de_lugar', true);
  }
  if (!conTitulo.length) return resultado(SIN_CIERRE, [], null, false);
  if (conTitulo.length > 1) return resultado(AMBIGUO, [], 'titulo_en_varias_paginas', true);

  const { i, y } = conTitulo[0];
  if (i === 0) return resultado(AMBIGUO, [], 'titulo_en_primera_pagina', true);
  if (hayContenidoEncima(paginas[i], filas[i], y)) {
    return resultado(AMBIGUO, [], 'titulo_comparte_pagina', true);
  }
  return resultado(COMPLETO, paginas.map((_, k) => k).slice(i), null, true);
}

module.exports = { clasificar, renglones, SOLO_CIERRE, COMPLETO, SIN_CIERRE, AMBIGUO, TITULO };
