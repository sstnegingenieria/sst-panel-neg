import { urlFicha } from './constantes.js';
import { cuantiaACop, fechaAIso, quitarSufijosDeFase, textoVisible } from './texto.js';

export const SELECTOR_FILAS = 'tr[id*="grdResultList_tr"]';
const CELDAS_ESPERADAS = 10;

export function filasDeResultados(doc) {
  return [...doc.querySelectorAll(SELECTOR_FILAS)].filter(
    (tr) => !tr.parentElement?.closest(SELECTOR_FILAS),
  );
}

/**
 * Lee las filas visibles. NO filtra ni verifica coincidencias: la descripción
 * viene cortada y la palabra buscada puede no aparecer en ella.
 * Una fila con otra cantidad de celdas no se lee por índice: se cuenta como
 * estructura cambiada.
 */
export function leerResultados(doc, palabraOrigen) {
  const procesos = [];
  let filasIrregulares = 0;
  for (const fila of filasDeResultados(doc)) {
    const celdas = [...fila.children].filter((c) => c.tagName === 'TD');
    if (celdas.length !== CELDAS_ESPERADAS) {
      filasIrregulares++;
      continue;
    }
    const [, entidad, referencia, descripcion, fase, publicacion, ofertas, cuantia, estado] =
      celdas.map(textoVisible);
    const id = fila.outerHTML.match(/CO1\.NTC\.\d+/)?.[0] ?? null;
    procesos.push({
      id_secop: id,
      referencia,
      referencia_sin_fase: quitarSufijosDeFase(referencia, fase),
      entidad,
      descripcion,
      fase,
      publicacion_iso: fechaAIso(publicacion),
      publicacion_cruda: publicacion,
      ofertas_desde_iso: fechaAIso(ofertas),
      ofertas_desde_cruda: ofertas,
      cuantia_cop: cuantiaACop(cuantia),
      cuantia_cruda: cuantia,
      estado,
      palabra_origen: palabraOrigen,
      sin_identificador: id === null,
      url_ficha: id ? urlFicha(id) : null,
    });
  }
  return { procesos, filasIrregulares };
}
