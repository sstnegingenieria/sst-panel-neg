import { describe, expect, it } from 'vitest';
import { detectarCaptcha } from '../lib/captcha.js';
import {
  camposFaltantes, enlaceVerMas, escribirCampo, estadoBusqueda, leerEnPantalla, llenarBusqueda,
  prepararVerMas,
} from '../lib/pagina.js';
import { aDocumento, fixture, montar } from './ayudas.js';

describe('detectarCaptcha', () => {
  it.each([
    '<iframe src="https://www.google.com/recaptcha/api2/anchor"></iframe>',
    '<iframe src="https://challenges.cloudflare.com/turnstile/v0/x"></iframe>',
    '<div class="g-recaptcha"></div>',
    '<input type="text" name="captchaCode">',
    '<div id="divCaptcha"><img src="x.png"></div>',
    '<p>Marque la casilla: No soy un robot</p>',
    '<h1>Verificación de seguridad</h1>',
  ])('detecta %s', (html) => {
    expect(detectarCaptcha(aDocumento(html))).toBe(true);
  });
  // Cargar el script no es pedir un captcha: si bastara, TODOS los turnos se detendrían.
  it.each([
    '<script src="https://www.google.com/recaptcha/api.js"></script>',
    '<script src="https://js.hcaptcha.com/1/api.js"></script>',
    '<script>var captchaKey = "x"; // no soy un robot</script>',
    '<noscript><iframe src="https://www.google.com/recaptcha/api/fallback"></iframe></noscript>',
    '<input type="hidden" name="captchaToken">',
    '<div id="captchaContainer"></div>',
    '<div class="g-recaptcha" data-size="invisible"></div>',
    '<div class="grecaptcha-badge"><iframe src="https://www.google.com/recaptcha/api2/anchor?size=invisible"></iframe></div>',
    '<div style="display:none"><iframe src="https://www.google.com/recaptcha/api2/bframe"></iframe></div>',
    '<div style="visibility:hidden"><div class="g-recaptcha"></div></div>',
    '<p>Este sitio está protegido por reCAPTCHA</p>',
    '<div id="neg-sabueso">SECOP pidió un captcha</div>',
  ])('lo pasivo no detiene: %s', (html) => {
    expect(detectarCaptcha(montar(`<body>${html}</body>`))).toBe(false);
  });
  it('la redirección a la página del captcha basta', () => {
    const url = 'https://community.secop.gov.co/Public/Common/GoogleReCaptcha/Index?previousUrl=x';
    expect(detectarCaptcha(aDocumento('<p>Espere</p>'), url)).toBe(true);
    expect(detectarCaptcha(aDocumento('<p>Espere</p>'), null)).toBe(false);
  });
  it('un desafío visible sí detiene, aunque haya además uno pasivo', () => {
    expect(detectarCaptcha(montar(
      '<body><div class="g-recaptcha" style="display:none"></div>'
      + '<iframe src="https://www.google.com/recaptcha/api2/bframe"></iframe></body>',
    ))).toBe(true);
  });
  it('no confunde la página normal ni el texto de un proceso', () => {
    expect(detectarCaptcha(fixture())).toBe(false);
    expect(detectarCaptcha(aDocumento(
      '<table><tr id="a_grdResultList_tr0"><td>Verificación de seguridad de redes</td></tr></table>',
    ))).toBe(false);
  });
});

describe('formulario y resultados', () => {
  it('escribe disparando input, keyup, change, blur con bubbles', () => {
    const el = document.createElement('input');
    const vistos = [];
    ['input', 'keyup', 'change', 'blur'].forEach((t) =>
      el.addEventListener(t, (e) => vistos.push(`${e.type}:${e.bubbles}`)));
    escribirCampo(el, 'obra');
    expect(el.value).toBe('obra');
    expect(vistos).toEqual(['input:true', 'keyup:true', 'change:true', 'blur:true']);
  });
  it('llena palabra, fecha, estado y ofertas desde hoy', () => {
    const doc = montar();
    const ahora = new Date('2026-12-29T22:12:00-05:00');
    expect(llenarBusqueda(doc, { palabra: 'eléctric', desde: '23/12/2026 12:00 AM', ahora }).faltantes).toEqual([]);
    expect(doc.getElementById('txtDescription').value).toBe('eléctric');
    expect(doc.getElementById('selRequestStatus').value).toBe('50');
    expect(doc.getElementById('dtmbTendersDeadlineFrom_txt').value).toBe('29/12/2026 12:00 AM');
    expect(estadoBusqueda(doc)).toBe('pendiente'); // las filas viejas no cuentan
    doc.querySelector('tbody').insertAdjacentHTML('beforeend', '<tr id="n_grdResultList_tr9"><td></td></tr>');
    expect(estadoBusqueda(doc)).toBe('filas');
  });
  it('enviar lo que se ve: lee las filas sin escribir ni hacer clic', () => {
    const doc = montar();
    const antes = doc.body.innerHTML;
    let clics = 0;
    const contar = () => { clics++; };
    doc.addEventListener('click', contar, true);
    const r = leerEnPantalla(doc);
    doc.removeEventListener('click', contar, true);
    expect(r.procesos.length).toBeGreaterThan(0);
    expect(r.captcha).toBe(false);
    expect(clics).toBe(0);
    expect(doc.body.innerHTML).toBe(antes);
  });
  it('reconoce la respuesta vacía', () => {
    const doc = montar('<p>No existen resultados que coincidan</p>');
    expect(estadoBusqueda(doc)).toBe('vacio');
  });
  it('dice qué campos faltan', () => {
    expect(camposFaltantes(fixture())).toEqual([]);
    const doc = fixture();
    doc.getElementById('btnSearchButton').remove();
    expect(camposFaltantes(doc)).toEqual(['btnSearchButton']);
  });
  it('encuentra «Ver más» sin depender de tildes ni mayúsculas', () => {
    const doc = montar();
    expect(enlaceVerMas(doc)).not.toBeNull();
    expect(prepararVerMas(doc)).toEqual({ hay: true, filas: 3 });
    expect(enlaceVerMas(montar('<a>VER MAS</a>'))).not.toBeNull();
    expect(enlaceVerMas(montar('<a style="display:none">Ver más</a>'))).toBeNull();
  });
});
