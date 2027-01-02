import { describe, expect, it } from 'vitest';
import { anotarCubiertas, armarAtraso, conAtraso } from '../lib/atraso.js';
import { anotarHuecos, repartirTurno } from '../lib/huecos.js';
import { palabrasDelTurno } from '../lib/palabras.js';
import { LIMITES } from '../limites.js';

const AHORA = Date.parse('2027-01-04T08:00:00-05:00');
const DESDE = '2026-12-23T00:00:00-05:00';
const HOY2 = new Date('2027-01-02T08:00:00-05:00');

describe('lo publicado antes de encender', () => {
  it('se arma una sola vez, sin fechas futuras ni más de 30 días atrás', () => {
    const a = armarAtraso(undefined, DESDE, AHORA);
    expect(a).toEqual({ desde_iso: DESDE, hechas: [] });
    expect(armarAtraso(a, '2027-01-01T00:00:00-05:00', AHORA)).toBe(a);
    expect(armarAtraso(undefined, '2027-02-01T00:00:00-05:00', AHORA)).toBeNull();
    expect(armarAtraso(undefined, 'ayer', AHORA)).toBeNull();
    expect(armarAtraso(undefined, '2026-01-01T00:00:00-05:00', AHORA).desde_iso)
      .toBe('2026-12-05T08:00:00-05:00');
  });

  it('cada palabra vuelve hasta ahí, aunque una prueba le pusiera una fecha más nueva', () => {
    const atraso = { desde_iso: DESDE, hechas: ['torre'] };
    const propias = { obra: '2027-01-02T09:00:00-05:00', andenes: '2026-12-01T00:00:00-05:00' };
    expect(conAtraso(propias, atraso, ['obra', 'andenes', 'torre', 'cubierta'], HOY2)).toEqual({
      obra: DESDE, andenes: propias.andenes, cubierta: DESDE,
    });
    expect(conAtraso(propias, null, ['obra'], HOY2)).toEqual(propias);
  });

  it('una palabra se da por hecha solo si la búsqueda llegó completa hasta ahí', () => {
    const atraso = { desde_iso: DESDE, hechas: [] };
    const cobertura = [
      { palabra: 'obra', desde_iso: DESDE, completa: true, cubierta: false },
      { palabra: 'torre', desde_iso: DESDE, completa: false },
      { palabra: 'andenes', desde_iso: '2027-01-02T09:00:00-05:00', completa: true },
    ];
    expect(anotarCubiertas(atraso, cobertura).hechas).toEqual(['obra']);
  });
});

describe('ningún turno gasta todo su cupo en lo atrasado', () => {
  const normales = palabrasDelTurno(undefined, 0).palabras;
  const tramo = (hasta) => ({ desde_iso: DESDE, hasta_iso: hasta });

  it('con todo atrasado quedan 4 búsquedas de hoy y van primero, sin pasar de 10', () => {
    const huecos = Object.fromEntries(normales.map((p) => [p, tramo('2026-12-30T00:00:00-05:00')]));
    const r = repartirTurno(huecos, normales, {});
    expect(r.palabras).toHaveLength(LIMITES.MAX_PALABRAS_TURNO);
    expect(Object.keys(r.huecos)).toHaveLength(6);
    expect(r.palabras.slice(0, 4).some((p) => p in r.huecos)).toBe(false);
  });

  it('la que no alcanzó turno sube: primero lo pendiente más reciente', () => {
    const huecos = Object.fromEntries(normales.map((p) => [p, tramo('2026-12-30T00:00:00-05:00')]));
    const primeras = Object.keys(repartirTurno(huecos, normales).huecos);
    const despues = anotarHuecos(huecos, primeras.map((palabra) => ({
      palabra, completa: true, cubierta: false, queda_hasta_iso: '2026-12-27T00:00:00-05:00',
    })), { soloHueco: true });
    const segundas = Object.keys(repartirTurno(despues, normales).huecos);
    expect(segundas.slice(0, 4).filter((p) => primeras.includes(p))).toEqual([]);
  });

  it('lo que desborda cada día no tapa lo de antes de encender: espera su turno', () => {
    const cobertura = (desde, queda, extra = {}) => [{
      palabra: 'obra', desde_iso: desde, completa: true, cubierta: false,
      queda_hasta_iso: queda, ...extra,
    }];
    const op = { atrasoDesde: DESDE };
    let h = anotarHuecos({}, cobertura(DESDE, '2026-12-30T00:00:00-05:00'), op);
    h = anotarHuecos(h, cobertura('2027-01-04T08:00:00-05:00', '2027-01-05T07:00:00-05:00'), op);
    expect(h.obra).toMatchObject({
      desde_iso: DESDE, hasta_iso: '2026-12-30T00:00:00-05:00', atraso: true,
      despues: { desde_iso: '2027-01-04T08:00:00-05:00', hasta_iso: '2027-01-05T07:00:00-05:00' },
    });
    const solo = { soloHueco: true };
    h = anotarHuecos(h, cobertura(DESDE, '2026-12-27T00:00:00-05:00'), solo);
    expect(h.obra.hasta_iso).toBe('2026-12-27T00:00:00-05:00');
    h = anotarHuecos(h, cobertura(DESDE, null, { cubierta: true }), solo);
    expect(h.obra).toEqual({
      desde_iso: '2027-01-04T08:00:00-05:00', hasta_iso: '2027-01-05T07:00:00-05:00',
    });
  });

  it('lo de antes de encender va por delante de los desbordes de hoy', () => {
    const huecos = {
      torre: tramo('2027-01-05T00:00:00-05:00'),
      obra: { ...tramo('2026-12-27T00:00:00-05:00'), atraso: true },
    };
    expect(repartirTurno(huecos, normales).palabras.slice(-2)).toEqual(['obra', 'torre']);
  });

  it('sin nada pendiente el turno es el normal', () => {
    expect(repartirTurno({}, normales)).toEqual({ palabras: normales, huecos: null });
  });
});
