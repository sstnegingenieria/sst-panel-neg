import { describe, expect, it } from 'vitest';
import { leerResultados } from '../lib/parser.js';
import { cuantiaACop, fechaAIso, fechaParaBuscador, quitarSufijosDeFase } from '../lib/texto.js';
import { aDocumento, fixture, fixtureHtml } from './ayudas.js';

const CLAVES = [
  'id_secop', 'referencia', 'referencia_sin_fase', 'entidad', 'descripcion', 'fase',
  'publicacion_iso', 'publicacion_cruda', 'ofertas_desde_iso', 'ofertas_desde_cruda',
  'cuantia_cop', 'cuantia_cruda', 'estado', 'palabra_origen', 'sin_identificador', 'url_ficha',
];

describe('leerResultados', () => {
  const { procesos, filasIrregulares } = leerResultados(fixture(), 'mejoramiento');
  const [a, b, c] = procesos;

  it('entrega exactamente las claves del contrato', () => {
    expect(filasIrregulares).toBe(0);
    expect(procesos).toHaveLength(3);
    procesos.forEach((p) => expect(Object.keys(p)).toEqual(CLAVES));
  });
  it('lee identificador, tildes, «++», fecha y cuantía', () => {
    expect(a).toMatchObject({
      id_secop: 'CO1.NTC.9000001',
      entidad: 'INSTITUCIÓN EDUCATIVA PEÑÓN DE PRUEBA++',
      publicacion_iso: '2026-12-27T15:21:00-05:00',
      publicacion_cruda: '27/12/2026 3:21 PM (UTC -5 horas)',
      ofertas_desde_iso: null,
      ofertas_desde_cruda: '-',
      cuantia_cop: 18000000,
      sin_identificador: false,
    });
    expect(a.url_ficha).toContain('noticeUID=CO1.NTC.9000001&isFromPublicArea=True');
  });
  it('fila sin CO1.NTC: se conserva y se marca', () => {
    expect(b).toMatchObject({ id_secop: null, sin_identificador: true, url_ficha: null });
  });
  it('recorta la fase solo en referencia_sin_fase', () => {
    expect(b.referencia).toContain('(Presentación de oferta)');
    expect(b.referencia_sin_fase).toBe('INV-002');
    expect(b.descripcion).toContain('(Presentación de oferta)');
    expect(c.referencia_sin_fase).toBe('INV-003 (Grupo 2)');
  });
  it('cuantía vacía y «-» son null', () => {
    expect([b.cuantia_cop, c.cuantia_cop]).toEqual([null, null]);
    expect([b.cuantia_cruda, c.cuantia_cruda]).toEqual(['', '-']);
  });
  it('no descarta la fila cuya descripción cortada no contiene la palabra', () => {
    expect(c.descripcion).not.toMatch(/mejoramiento/i);
    expect(c.palabra_origen).toBe('mejoramiento');
  });
  it('cero filas', () => {
    expect(leerResultados(aDocumento('<p>No existen resultados</p>'), 'x').procesos).toEqual([]);
  });
  it('una fila de 9 celdas no se lee por índice', () => {
    const r = leerResultados(aDocumento(fixtureHtml().replace('<td>HOSPITAL IMAGINARIO</td>', '')), 'x');
    expect(r.filasIrregulares).toBe(1);
    expect(r.procesos).toHaveLength(2);
  });
});

describe('formatos', () => {
  it('fecha para el buscador, en hora de Colombia', () => {
    expect(fechaParaBuscador(new Date('2026-12-23T18:00:00Z'))).toBe('23/12/2026 12:00 AM');
    expect(fechaParaBuscador(new Date('2026-01-05T03:00:00Z'))).toBe('4/01/2026 12:00 AM');
  });
  it('fecha a ISO', () => {
    expect(fechaAIso('27/12/2026 12:00 AM')).toBe('2026-12-27T00:00:00-05:00');
    expect(fechaAIso('27/12/2026 0:00 AM')).toBe('2026-12-27T00:00:00-05:00');
    expect(fechaAIso('27/12/2026 12:00 PM')).toBe('2026-12-27T12:00:00-05:00');
    expect(fechaAIso('27/12/2026 11:59 p.m.')).toBe('2026-12-27T23:59:00-05:00');
    expect(fechaAIso('31/02/2026 1:00 PM')).toBeNull();
    expect(fechaAIso('-')).toBeNull();
  });
  it('cuantía', () => {
    expect(cuantiaACop('18.000.000 COP')).toBe(18000000);
    expect(cuantiaACop('1.234,50 COP')).toBe(1234.5);
    for (const v of ['', '-', '0 COP', '100 USD', undefined]) expect(cuantiaACop(v)).toBeNull();
  });
  it('sufijos de fase', () => {
    expect(quitarSufijosDeFase('R-1 (Fase de Selección (Presentación de oferta))')).toBe('R-1');
    expect(quitarSufijosDeFase('R-1 (Lote 1) (Presentación de ofertas)')).toBe('R-1 (Lote 1)');
    expect(quitarSufijosDeFase('R-1)')).toBe('R-1)');
  });
});
