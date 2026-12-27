import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const aDocumento = (html) => new DOMParser().parseFromString(html, 'text/html');
export const fixtureHtml = () =>
  readFileSync(resolve(process.cwd(), 'extension-sabueso/__tests__/fixtures/resultados.html'), 'utf8');
export const fixture = () => aDocumento(fixtureHtml());
/** Instala el fixture en el document vivo (para estilos calculados y eventos). */
export function montar(html = fixtureHtml()) {
  document.documentElement.innerHTML = aDocumento(html).documentElement.innerHTML;
  return document;
}
