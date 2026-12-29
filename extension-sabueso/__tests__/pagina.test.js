import { describe, expect, it } from 'vitest';
import { detectarCaptcha } from '../lib/captcha.js';
import {
  camposFaltantes, enlaceVerMas, escribirCampo, estadoBusqueda, llenarBusqueda, prepararVerMas,
} from '../lib/pagina.js';
import { aDocumento, fixture, montar } from './ayudas.js';

describe('detectarCaptcha', () => {
  it.each([
    '<iframe src="https://www.google.com/recaptcha/api2/anchor"></iframe>',
    '<script src="https://js.hcaptcha.com/1/api.js"></script>',
    '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>',
    '<div class="g-recaptcha"></div>',
    '<p>Marque la casilla: No soy un robot</p>',
    '<h1>Verificación de seguridad</h1>',
  ])('detecta %s', (html) => {
    expect(detectarCaptcha(aDocumento(html))).toBe(true);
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
  it('llena palabra, fecha y estado; no toca los campos vetados', () => {
    const doc = montar();
    expect(llenarBusqueda(doc, { palabra: 'eléctric', desde: '23/12/2026 12:00 AM' }).faltantes).toEqual([]);
    expect(doc.getElementById('txtDescription').value).toBe('eléctric');
    expect(doc.getElementById('selRequestStatus').value).toBe('50');
    expect(doc.getElementById('dtmbTendersDeadlineFrom_txt').value).toBe('');
    expect(estadoBusqueda(doc)).toBe('pendiente'); // las filas viejas no cuentan
    doc.querySelector('tbody').insertAdjacentHTML('beforeend', '<tr id="n_grdResultList_tr9"><td></td></tr>');
    expect(estadoBusqueda(doc)).toBe('filas');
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
