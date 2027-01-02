// Lectura de la ficha pública. Todo se busca por ETIQUETA, nunca por posición.
// Lo que no se pueda determinar con certeza queda en null. No descarga ni abre
// ningún documento.
import { detectarCaptcha } from './captcha.js';
import { cuantiaACop, fechaAIso, limpiar, plano, textoVisible } from './texto.js';

const FECHA = /\d{1,2}\/\d{1,2}\/\d{4}/;
const ARCHIVO = /\.(pdf|docx?|xlsx?|pptx?|zip|rar|7z|dwg|jpe?g|png|p7m)$/i;

/** Pares {etiqueta, valor, celda} de cada fila de tabla y lista <dt>/<dd>. */
function pares(doc) {
  const salida = [];
  for (const tr of doc.querySelectorAll('tr')) {
    const celdas = [...tr.children].filter((c) => /^T[DH]$/.test(c.tagName) && textoVisible(c));
    // Filas contenedoras de maquetación no son un par etiqueta/valor.
    if (celdas.length < 2 || celdas[0].querySelector('table')) continue;
    salida.push({
      etiqueta: textoVisible(celdas[0]),
      valor: limpiar(celdas.slice(1).map(textoVisible).join(' ')),
      celdas: celdas.slice(1),
      fila: tr,
    });
  }
  for (const dt of doc.querySelectorAll('dt')) {
    const dd = dt.nextElementSibling;
    if (dd?.tagName === 'DD') salida.push({ etiqueta: textoVisible(dt), valor: textoVisible(dd), celdas: [dd], fila: dt.parentElement });
  }
  return salida;
}

/** Valor único para las etiquetas que cumplen el patrón; null si no hay o se contradicen. */
function valorDe(lista, patron) {
  const valores = new Set(lista.filter((p) => patron.test(plano(p.etiqueta)) && p.valor).map((p) => p.valor));
  return valores.size === 1 ? [...valores][0] : null;
}

function leerCronograma(lista) {
  const eventos = lista
    .filter((p) => FECHA.test(p.valor) && !FECHA.test(p.etiqueta))
    .map((p) => ({ etiqueta: p.etiqueta, fecha_iso: fechaAIso(p.valor), fecha_cruda: p.valor }));

  const interes = new Set();
  const limitacion = new Set();
  let ambiguo = false;
  for (const e of eventos) {
    const t = plano(e.etiqueta);
    const hablaDeLimitar = /limita/.test(t) && /mi?pymes?/.test(t);
    const hablaDeInteres = /manifesta\w*( de)? interes/.test(t);
    if (hablaDeLimitar && hablaDeInteres) ambiguo = true;
    else if (hablaDeLimitar) limitacion.add(e.fecha_iso);
    else if (hablaDeInteres) interes.add(e.fecha_iso);
    else if (/manifesta|limita|mi?pyme/.test(t)) ambiguo = true;
  }
  if (interes.size > 1 || limitacion.size > 1) ambiguo = true;
  const unico = (s) => (!ambiguo && s.size === 1 ? [...s][0] : null);
  return {
    cronograma: eventos,
    cronograma_ambiguo: ambiguo,
    manifestacion_interes_iso: unico(interes),
    solicitud_limitacion_mipyme_iso: unico(limitacion),
  };
}

// «Sí/No» muestra siempre las dos opciones: solo vale cuál está marcada.
function leerLimitacion(doc, lista) {
  const fila = lista.find((p) => /limitacion de todo el proceso a mi?pymes/.test(plano(p.etiqueta)))?.fila;
  if (!fila) return null;
  const marcados = [...fila.querySelectorAll('input[type="radio"], input[type="checkbox"]')].filter((i) => i.checked);
  if (marcados.length !== 1) return null;
  const input = marcados[0];
  const rotulo =
    (input.id && [...doc.querySelectorAll('label')].find((l) => l.htmlFor === input.id)) ||
    input.closest('label') ||
    input.nextElementSibling;
  const texto = plano(rotulo ? rotulo.textContent : input.nextSibling?.textContent);
  if (texto === 'si') return true;
  if (texto === 'no') return false;
  return null;
}

/** La fecha única de las filas con esa etiqueta; null si no hay o se contradicen. */
function fechaDe(lista, patron) {
  const fechas = new Set(
    lista.filter((p) => patron.test(plano(p.etiqueta))).map((p) => fechaAIso(p.valor)).filter(Boolean),
  );
  return fechas.size === 1 ? [...fechas][0] : null;
}

/**
 * ¿Ya tiene dueño? Solo sí o no: el nombre del adjudicado no sale de la ficha.
 * Sin haber reconocido la ficha (sin «Tipo de proceso» ni nada parecido), «no
 * se sabe».
 */
function leerDueno(lista, reconocida, ahora) {
  const hayProveedor = lista.some(
    (p) => /^proveedor(es)? adjudicados?\b/.test(plano(p.etiqueta)) && limpiar(p.valor).replace(/^-$/, ''),
  );
  const firma = fechaDe(lista, /^fecha de firma del contrato\s*:?$/);
  const firmado = firma !== null && Date.parse(firma) <= ahora.getTime();
  return {
    adjudicado: hayProveedor ? true : reconocida ? false : null,
    contrato_firmado: firmado ? true : reconocida ? false : null,
  };
}

export function leerFicha(doc, idSecop, ahora = new Date()) {
  if (detectarCaptcha(doc)) return { captcha: true };
  const lista = pares(doc);
  const precioCrudo = valorDe(lista, /^precio (base )?estimado( total)?\s*:?$|^precio base\s*:?$/);
  const unspsc = new Set();
  for (const p of lista) {
    if (/unspsc|codigos? (de )?categoria|categoria principal|categorias adicionales/.test(plano(p.etiqueta))) {
      (p.valor.match(/\b\d{8}\b/g) ?? []).forEach((c) => unspsc.add(c));
    }
  }
  const documentos = new Set(
    [...doc.querySelectorAll('a, td, span, li')]
      .filter((n) => !n.querySelector('a, td, span, li'))
      .map(textoVisible)
      .filter((t) => ARCHIVO.test(t)),
  );
  const tipoProceso = valorDe(lista, /^tipo de proceso\s*:?$/);
  return {
    captcha: false,
    ficha: {
      id_secop: idSecop,
      precio_estimado_cop: precioCrudo ? cuantiaACop(precioCrudo) : null,
      precio_estimado_crudo: precioCrudo,
      objeto: valorDe(lista, /^(descripcion|objeto( del (contrato|proceso))?)\s*:?$/),
      codigos_unspsc: [...unspsc],
      limitado_mipyme: leerLimitacion(doc, lista),
      // Desde el principio: «¿Permitir visitas al lugar de ejecución?» no es la dirección.
      direccion_ejecucion: valorDe(lista, /^(direccion|lugar) de ejecucion/),
      tipo_proceso: tipoProceso,
      ...leerDueno(lista, tipoProceso !== null, ahora),
      cierre_iso: fechaDe(lista, /^(fecha (limite )?(de )?)?presentacion de (las )?ofertas\s*:?$/),
      garantias: lista
        .filter((p) => /garantia/.test(plano(p.etiqueta)) && p.valor)
        .map((p) => ({ etiqueta: p.etiqueta, valor: p.valor })),
      documentos: [...documentos],
      ...leerCronograma(lista),
    },
  };
}
