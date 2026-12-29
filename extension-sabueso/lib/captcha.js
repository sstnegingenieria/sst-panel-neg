import { plano, visible } from './texto.js';
import { SELECTOR_FILAS } from './parser.js';

const PROVEEDORES = /recaptcha|hcaptcha|turnstile|challenges\.cloudflare|captcha/i;
/** La página a la que SECOP manda a quien tiene que resolver un captcha. */
const PAGINA_CAPTCHA = /\/Public\/Common\/GoogleReCaptcha/i;
const WIDGETS = '.g-recaptcha, .h-captcha, .cf-turnstile';
/** Por el nombre no basta: un contenedor vacío no le pide nada a nadie. */
const POR_NOMBRE = '[id*="captcha" i], [name*="captcha" i]';
const conContenido = (n) => n.childElementCount > 0 || /^(INPUT|IMG|IFRAME|CANVAS)$/.test(n.tagName);
// Frases específicas: «verificación» a secas es vocabulario normal de contratación.
const FRASES = /no soy un robot|i'?m not a robot|verifi(que|ca) que (usted )?(es|eres) (un )?humano|verificacion (humana|de seguridad)|verify (that )?you are human|captcha/;
/** El aviso legal de un reCAPTCHA invisible no es un desafío. */
const AVISO_LEGAL = /(protegido|protected) (por|by) recaptcha/g;
// No cuentan: código, lo que la extensión misma pinta, la insignia del
// reCAPTCHA invisible y el texto de los procesos.
const AJENO = `script, style, noscript, template, link, #neg-sabueso, .grecaptcha-badge, ${SELECTOR_FILAS}`;

const pasivo = (n) =>
  !!n.closest(AJENO)
  || n.getAttribute('data-size') === 'invisible'
  || /[?&]size=invisible/.test(n.getAttribute('src') ?? '')
  || (n.tagName === 'INPUT' && n.type === 'hidden')
  || !visible(n);

function textoQueSeVe(doc) {
  const paseo = doc.createTreeWalker(doc.body, 4 /* solo texto */);
  let texto = '';
  for (let n = paseo.nextNode(); n; n = paseo.nextNode()) {
    const padre = n.parentElement;
    if (padre && !padre.closest(AJENO) && visible(padre)) texto += n.textContent;
  }
  return texto;
}

/**
 * Devuelve true si la página está pidiendo un captcha: la redirección de SECOP o
 * un desafío VISIBLE. Que la página cargue el script de reCAPTCHA no lo es. Solo
 * DETECTA: la extensión nunca intenta resolverlo, evitarlo ni buscar otra ruta.
 */
export function detectarCaptcha(doc, url) {
  // Desde la pestaña llega `null`: la dirección sale del propio documento.
  if (PAGINA_CAPTCHA.test(url ?? doc.location?.href ?? '')) return true;
  const marcos = [...doc.querySelectorAll('iframe[src]')]
    .filter((n) => PROVEEDORES.test(n.getAttribute('src')));
  const nombrados = [...doc.querySelectorAll(POR_NOMBRE)].filter(conContenido);
  if ([...marcos, ...doc.querySelectorAll(WIDGETS), ...nombrados].some((n) => !pasivo(n))) return true;
  if (!doc.body) return false;
  return FRASES.test(plano(textoQueSeVe(doc)).replace(AVISO_LEGAL, ''));
}
