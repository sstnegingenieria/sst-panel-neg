'use strict';

/**
 * Texto por página de un PDF, con su posición, leyendo los content streams.
 *
 * Alcance: los PDF que genera la app (paquete `pdf` de Dart): fuentes estándar
 * (Helvetica) con codificación WinAnsi y textos como cadenas literales. No es
 * un extractor general: un PDF con fuentes compuestas (Type0/CID) da texto
 * ilegible, y el clasificador lo trata como "no se puede decidir" (revisar),
 * nunca como una clasificación a medias.
 *
 * No usa ninguna dependencia aparte de pdf-lib (que ya trae la inflación de
 * FlateDecode).
 */

const zlib = require('zlib');
const { PDFArray, PDFName, PDFRawStream, PDFStream, decodePDFRawStream } = require('pdf-lib');

// Tope del content stream ya descomprimido: un PDF preparado para inflarse sin
// fin no puede tumbar la función por memoria.
const MAX_CONTENIDO = 20 * 1024 * 1024;

// WinAnsi (cp1252) difiere de latin1 solo en 0x80-0x9F.
const WIN_ANSI_ALTOS = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡',
  0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž',
  0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—',
  0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ',
};

function deWinAnsi(bytes) {
  let s = '';
  for (const b of bytes) s += WIN_ANSI_ALTOS[b] || String.fromCharCode(b);
  return s;
}

const ESPACIOS = new Set([0, 9, 10, 12, 13, 32]);
const DELIMITADORES = new Set('()<>[]{}/%'.split('').map((c) => c.charCodeAt(0)));

/** Cadena literal desde `i` (que apunta a "("). Devuelve [bytes, siguiente]. */
function cadenaLiteral(b, i) {
  const salida = [];
  let nivel = 1;
  i += 1;
  while (i < b.length) {
    const c = b[i];
    if (c === 0x5c) { // backslash
      const s = b[i + 1];
      i += 2;
      if (s === 0x6e) salida.push(10);
      else if (s === 0x72) salida.push(13);
      else if (s === 0x74) salida.push(9);
      else if (s === 0x62) salida.push(8);
      else if (s === 0x66) salida.push(12);
      else if (s >= 0x30 && s <= 0x37) {
        let oct = String.fromCharCode(s);
        while (oct.length < 3 && b[i] >= 0x30 && b[i] <= 0x37) oct += String.fromCharCode(b[i++]);
        salida.push(parseInt(oct, 8) & 0xff);
      } else if (s === 13) {
        if (b[i] === 10) i += 1;
      } else if (s !== 10 && s !== undefined) salida.push(s);
      continue;
    }
    if (c === 0x28) nivel += 1;
    if (c === 0x29) {
      nivel -= 1;
      if (nivel === 0) return [salida, i + 1];
    }
    salida.push(c);
    i += 1;
  }
  return [salida, i];
}

function cadenaHex(b, i) {
  let hex = '';
  i += 1;
  while (i < b.length && b[i] !== 0x3e) {
    if (!ESPACIOS.has(b[i])) hex += String.fromCharCode(b[i]);
    i += 1;
  }
  if (hex.length % 2) hex += '0';
  const salida = [];
  for (let k = 0; k < hex.length; k += 2) salida.push(parseInt(hex.slice(k, k + 2), 16) || 0);
  return [salida, i + 1];
}

/** Recorre los tokens: `alOperador(nombre, operandos)`. */
function recorrer(b, alOperador) {
  let i = 0;
  const pila = []; // operandos; los arrays se abren como marcas
  const arrays = [];
  const empujar = (v) => (arrays.length ? arrays[arrays.length - 1] : pila).push(v);
  while (i < b.length) {
    const c = b[i];
    if (ESPACIOS.has(c)) { i += 1; continue; }
    if (c === 0x25) { // comentario
      while (i < b.length && b[i] !== 10 && b[i] !== 13) i += 1;
      continue;
    }
    if (c === 0x28) {
      const [s, j] = cadenaLiteral(b, i);
      empujar({ texto: s });
      i = j;
      continue;
    }
    if (c === 0x3c) {
      if (b[i + 1] === 0x3c) { i += 2; continue; } // diccionario en línea
      const [s, j] = cadenaHex(b, i);
      empujar({ texto: s });
      i = j;
      continue;
    }
    if (c === 0x3e) { i += 1; continue; }
    if (c === 0x5b) { arrays.push([]); i += 1; continue; }
    if (c === 0x5d) {
      const a = arrays.pop() || [];
      empujar(a);
      i += 1;
      continue;
    }
    if (c === 0x7b || c === 0x7d || c === 0x29) { i += 1; continue; }
    // nombre, número u operador
    let j = i + 1;
    while (j < b.length && !ESPACIOS.has(b[j]) && !DELIMITADORES.has(b[j])) j += 1;
    let palabra = '';
    for (let k = i; k < j; k += 1) palabra += String.fromCharCode(b[k]);
    i = j;
    if (palabra[0] === '/') { empujar({ nombre: palabra.slice(1) }); continue; }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(palabra)) { empujar(Number(palabra)); continue; }
    if (palabra === 'BI') { // imagen en línea: saltar hasta EI
      while (i < b.length && !(b[i] === 0x45 && b[i + 1] === 0x49 && ESPACIOS.has(b[i - 1]))) i += 1;
      i += 2;
      pila.length = 0;
      continue;
    }
    alOperador(palabra, pila.splice(0, pila.length));
  }
}

// Matrices PDF [a b c d e f]; `multiplicar(m, n)` = m seguida de n.
const IDENTIDAD = [1, 0, 0, 1, 0, 0];
const multiplicar = (m, n) => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];

/**
 * Fragmentos de texto e imágenes de un content stream, en coordenadas de la
 * página (origen abajo a la izquierda).
 */
function leerContenido(bytes) {
  const textos = [];
  const imagenes = [];
  let ctm = IDENTIDAD;
  const pilaGs = [];
  let tm = IDENTIDAD;
  let tlm = IDENTIDAD;
  let interlinea = 0;

  const mover = (tx, ty) => {
    tlm = multiplicar([1, 0, 0, 1, tx, ty], tlm);
    tm = tlm;
  };
  const mostrar = (partes) => {
    let s = '';
    for (const p of partes) {
      if (p && p.texto) s += deWinAnsi(p.texto);
      // Un desplazamiento grande dentro de TJ separa palabras.
      else if (typeof p === 'number' && p < -150) s += ' ';
    }
    if (!s.trim()) return;
    const m = multiplicar(tm, ctm);
    textos.push({ x: m[4], y: m[5], texto: s });
  };

  recorrer(bytes, (op, a) => {
    switch (op) {
      case 'q': pilaGs.push(ctm); break;
      case 'Q': ctm = pilaGs.pop() || IDENTIDAD; break;
      case 'cm': if (a.length >= 6) ctm = multiplicar(a.slice(-6), ctm); break;
      case 'BT': tm = IDENTIDAD; tlm = IDENTIDAD; break;
      case 'Tm': if (a.length >= 6) { tlm = a.slice(-6); tm = tlm; } break;
      case 'Td': if (a.length >= 2) mover(a[a.length - 2], a[a.length - 1]); break;
      case 'TD':
        if (a.length >= 2) {
          interlinea = -a[a.length - 1];
          mover(a[a.length - 2], a[a.length - 1]);
        }
        break;
      case 'TL': if (a.length) interlinea = a[a.length - 1]; break;
      case 'T*': mover(0, -interlinea); break;
      case 'Tj': mostrar(a.slice(-1)); break;
      case 'TJ': if (Array.isArray(a[a.length - 1])) mostrar(a[a.length - 1]); break;
      case "'": mover(0, -interlinea); mostrar(a.slice(-1)); break;
      case '"': mover(0, -interlinea); mostrar(a.slice(-1)); break;
      case 'Do': {
        imagenes.push({ x: ctm[4], y: ctm[5], alto: Math.abs(ctm[3]), ancho: Math.abs(ctm[0]) });
        break;
      }
      default: break;
    }
  });
  return { textos, imagenes };
}

function bytesDeStream(stream) {
  if (stream instanceof PDFRawStream) {
    const { dict } = stream;
    const filtro = dict.get(PDFName.of('Filter'));
    if (filtro === PDFName.of('FlateDecode') && !dict.get(PDFName.of('DecodeParms'))) {
      return zlib.inflateSync(stream.contents, { maxOutputLength: MAX_CONTENIDO });
    }
    if (!filtro) return stream.contents;
    return decodePDFRawStream(stream).decode();
  }
  if (stream instanceof PDFStream && typeof stream.getUnencodedContents === 'function') {
    return stream.getUnencodedContents();
  }
  throw new Error('content stream no legible');
}

/** Bytes de los content streams de una página, concatenados. */
function contenidoDePagina(pagina) {
  const contents = pagina.node.get(PDFName.of('Contents'));
  if (!contents) return new Uint8Array(0);
  const ctx = pagina.doc.context;
  const resuelto = ctx.lookup(contents);
  const streams = resuelto instanceof PDFArray
    ? resuelto.asArray().map((r) => ctx.lookup(r))
    : [resuelto];
  const trozos = streams.map((s) => Buffer.from(bytesDeStream(s)));
  return Buffer.concat(trozos.flatMap((t) => [t, Buffer.from('\n')]));
}

/**
 * Páginas de un `PDFDocument` ya cargado: `{ textos, imagenes, alto }`.
 * `textos` queda en el orden en que se dibujan.
 */
function paginasConTexto(doc) {
  return doc.getPages().map((pagina) => ({
    alto: pagina.getHeight(),
    ...leerContenido(contenidoDePagina(pagina)),
  }));
}

module.exports = { paginasConTexto, leerContenido, deWinAnsi };
