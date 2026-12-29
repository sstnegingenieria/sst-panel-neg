import { plano, textoVisible } from './texto.js';
import { SELECTOR_FILAS } from './parser.js';

const PROVEEDORES = /recaptcha|hcaptcha|turnstile|challenges\.cloudflare|captcha/i;
// Frases específicas: «verificación» a secas es vocabulario normal de contratación.
const FRASES = /no soy un robot|i'?m not a robot|verifi(que|ca) que (usted )?(es|eres) (un )?humano|verificacion (humana|de seguridad)|verify (that )?you are human|captcha/;

/**
 * Devuelve true si la página muestra señales de captcha. Solo DETECTA: la
 * extensión nunca intenta resolverlo, evitarlo ni buscar otra ruta.
 */
export function detectarCaptcha(doc) {
  for (const n of doc.querySelectorAll('iframe[src], script[src]')) {
    if (PROVEEDORES.test(n.getAttribute('src'))) return true;
  }
  if (doc.querySelector('.g-recaptcha, .h-captcha, .cf-turnstile, [id*="captcha" i], [name*="captcha" i]')) {
    return true;
  }
  if (!doc.body) return false;
  const cuerpo = doc.body.cloneNode(true);
  // El texto de los procesos no es un desafío.
  cuerpo.querySelectorAll(SELECTOR_FILAS).forEach((n) => n.remove());
  return FRASES.test(plano(textoVisible(cuerpo)));
}
