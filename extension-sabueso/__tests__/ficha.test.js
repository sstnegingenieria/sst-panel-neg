// HTML armado a mano: se copian la forma y las etiquetas de una ficha, no datos.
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
  // La forma vista en fichas reales: el adjudicado va en la tabla de publicidad
  // y la firma, en el cronograma.
  const AHORA = new Date('2026-12-29T22:00:00-05:00');
  const leer = (filas) => leerFicha(aDocumento(`<table>${filas}</table>`), 'CO1.NTC.9000002', AHORA).ficha;
  const TIPO = par('Tipo de proceso', 'Contratación régimen especial');

  it('con proveedor adjudicado: dice que sí y el nombre no sale', () => {
    const f = leer(TIPO + '<tr><td>Proveedor adjudicado</td><td>PERSONA DE PRUEBA SAS</td><td></td></tr>');
    expect(f).toMatchObject({ tipo_proceso: 'Contratación régimen especial', adjudicado: true });
    expect(JSON.stringify(f)).not.toContain('PERSONA DE PRUEBA');
  });

  it('contrato firmado solo cuenta la «Fecha de Firma del Contrato» ya pasada', () => {
    const firma = (etiqueta, fecha) => leer(TIPO + par(etiqueta, fecha)).contrato_firmado;
    expect(firma('Fecha de Firma del Contrato', '9/11/2026 12:00:00 PM ((UTC-05:00) Bogotá)')).toBe(true);
    expect(firma('Fecha de Firma del Contrato', '9/02/2027 12:00:00 PM')).toBe(false);
    // En un proceso abierto es la fecha PREVISTA, no un hecho.
    expect(firma('Firma del Contrato', '8/02/2026')).toBe(false);
  });

  it('el cierre sale de «Presentación de Ofertas», aunque traiga la cuenta regresiva', () => {
    const f = leer(TIPO + par('Presentación de Ofertas', '26 días para terminar (25/01/2027 8:00:00 AM((UTC-05:00) Bogotá))'));
    expect(f).toMatchObject({ cierre_iso: '2027-01-25T08:00:00-05:00', adjudicado: false, contrato_firmado: false });
  });

  it('una página que no se reconoce no afirma que no haya adjudicado', () => {
    expect(leer(par('Otra cosa', 'x'))).toMatchObject({
      tipo_proceso: null, adjudicado: null, contrato_firmado: null, cierre_iso: null,
    });
  });

  it('captcha en la ficha', () => {
    expect(leerFicha(aDocumento('<div class="g-recaptcha"></div>'), 'x')).toEqual({ captcha: true });
  });
});

describe('ficha · dirección y cierre', () => {
  const VISITAS = par('¿Permitir visitas al lugar de ejecución?', 'No');

  it('la pregunta de las visitas no tapa la dirección', () => {
    const dir = 'Transversal 33 Nro. 47 A – 35 Sur Barrio Fátima Bogotá Distrito Capital de Bogotá COLOMBIA';
    const f = ficha(par('Dirección de ejecución del contrato', dir) + VISITAS);
    expect(f.direccion_ejecucion).toBe(dir);
  });

  it.each(['Fecha límite de presentación de ofertas', 'Fecha de presentación de las ofertas'])(
    'el cierre también sale de «%s»', (etiqueta) => {
      const f = ficha(par(etiqueta, '14/01/2027 5:00 p. m.'));
      expect(f.cierre_iso).toBe('2027-01-14T17:00:00-05:00');
    });
});
