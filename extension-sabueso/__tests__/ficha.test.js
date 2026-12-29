// La estructura de estos HTML es INVENTADA: no hay muestra de una ficha real.
import { describe, expect, it } from 'vitest';
import { leerFicha } from '../lib/ficha.js';
import { aDocumento } from './ayudas.js';

const ficha = (filas) => leerFicha(aDocumento(`<table>${filas}</table>`), 'CO1.NTC.9000001').ficha;
const par = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
const INTERES = 'Plazo para manifestación de interés';
const LIMITA = 'Plazo para solicitar limitación a MiPymes';
const limitacion = (marcada) => par(
  'Limitación de todo el proceso a MiPymes',
  ['Sí', 'No'].map((t, i) =>
    `<input type="radio" name="l" id="l${i}" ${marcada === t ? 'checked' : ''}><label for="l${i}">${t}</label>`).join(''),
);

describe('leerFicha', () => {
  it('lee por etiqueta y distingue los dos plazos, sin importar el orden', () => {
    const f = ficha(
      par(LIMITA, '2/01/2027 5:00 PM') + par(INTERES, '5/01/2027 5:00 PM') +
      par('Precio estimado', '20.000.000 COP') + par('Código UNSPSC', '72101500 - Mantenimiento') +
      par('Documento', '<a>pliego.pdf</a>'),
    );
    expect(f).toMatchObject({
      manifestacion_interes_iso: '2027-01-05T17:00:00-05:00',
      solicitud_limitacion_mipyme_iso: '2027-01-02T17:00:00-05:00',
      cronograma_ambiguo: false,
      precio_estimado_cop: 20000000,
      codigos_unspsc: ['72101500'],
      documentos: ['pliego.pdf'],
    });
  });
  it('plazo de «manifestación» indistinguible: ambos nulos', () => {
    const f = ficha(par('Plazo de manifestaciones', '2/01/2027') + par(INTERES, '5/01/2027'));
    expect(f).toMatchObject({
      cronograma_ambiguo: true, manifestacion_interes_iso: null, solicitud_limitacion_mipyme_iso: null,
    });
  });
  it('limitación: solo cuenta la opción marcada; si no se sabe, null', () => {
    expect(ficha(limitacion('Sí')).limitado_mipyme).toBe(true);
    expect(ficha(limitacion('No')).limitado_mipyme).toBe(false);
    expect(ficha(limitacion(null)).limitado_mipyme).toBeNull();
    expect(ficha(par('Limitación de todo el proceso a MiPymes', 'Sí No')).limitado_mipyme).toBeNull();
  });
  it('captcha en la ficha', () => {
    expect(leerFicha(aDocumento('<div class="g-recaptcha"></div>'), 'x')).toEqual({ captcha: true });
  });
});
