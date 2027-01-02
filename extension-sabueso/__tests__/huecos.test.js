import { describe, expect, it } from 'vitest';
import { anotarHuecos, palabrasConHueco } from '../lib/huecos.js';
import { fechaHoraParaBuscador } from '../lib/texto.js';
import { ejecutarTurno } from '../lib/turno.js';

const D = '2026-01-01T00:00:00-05:00';
const H = '2026-01-10T10:00:00-05:00';
const antes = '2026-01-07T08:00:00-05:00';
const cob = (extra) => ({ palabra: 'a', desde_iso: D, completa: true, cubierta: false, queda_hasta_iso: H, ...extra });

describe('el hueco por palabra', () => {
  it('un turno al tope lo anota con sus dos fechas', () => {
    expect(anotarHuecos({}, [cob()])).toEqual({ a: { desde_iso: D, hasta_iso: H } });
  });
  it('uno nuevo se une al que ya había en un solo tramo', () => {
    const nuevo = cob({ desde_iso: H, queda_hasta_iso: '2026-01-12T00:00:00-05:00' });
    expect(anotarHuecos({ a: { desde_iso: D, hasta_iso: antes } }, [nuevo]))
      .toEqual({ a: { desde_iso: D, hasta_iso: '2026-01-12T00:00:00-05:00' } });
  });
  it('un turno normal completo no borra un hueco más viejo que su fecha', () => {
    const previo = { a: { desde_iso: D, hasta_iso: antes } };
    expect(anotarHuecos(previo, [cob({ desde_iso: H, cubierta: true, queda_hasta_iso: null })])).toEqual(previo);
  });
  it('el turno del hueco recorta, y borra solo cuando quedó cubierto', () => {
    const previo = { a: { desde_iso: D, hasta_iso: H } };
    const solo = { soloHueco: true };
    expect(anotarHuecos(previo, [cob({ queda_hasta_iso: antes })], solo))
      .toEqual({ a: { desde_iso: D, hasta_iso: antes } });
    expect(anotarHuecos(previo, [cob({ cubierta: true, queda_hasta_iso: null })], solo)).toEqual({});
    // Cortada sin haber leído nada: se queda como estaba.
    expect(anotarHuecos(previo, [cob({ completa: false, queda_hasta_iso: null })], solo)).toEqual(previo);
  });
  it('si no avanza se conserva marcado, y solo con marcados no hay turno del hueco', () => {
    const previo = { a: { desde_iso: D, hasta_iso: H } };
    const despues = anotarHuecos(previo, [cob()], { soloHueco: true });
    expect(despues).toEqual({ a: { desde_iso: D, hasta_iso: H, sin_avance: true } });
    expect(palabrasConHueco(despues)).toEqual([]);
    expect(palabrasConHueco({ ...despues, b: { desde_iso: H, hasta_iso: H } })).toEqual(['b', 'a']);
  });
  it('la hora va en el formato del buscador', () => {
    expect(fechaHoraParaBuscador(new Date('2026-01-10T00:05:00-05:00'))).toBe('10/01/2026 12:05 AM');
    expect(fechaHoraParaBuscador(new Date('2026-01-10T15:21:00-05:00'))).toBe('10/01/2026 3:21 PM');
  });
  it('el turno del hueco busca cada palabra entre sus dos fechas', async () => {
    const vistas = [];
    const lote = await ejecutarTurno({
      pagina: {
        preparar: async () => ({ captcha: false, faltantes: [] }),
        buscar: async (p, desde, hasta) => { vistas.push([p, desde, hasta]); return { estado: 'vacio' }; },
      },
      palabras: ['a'], desde: new Date(H), huecos: { a: { desde_iso: D, hasta_iso: H } },
      dormir: async () => {}, turnoId: 't',
    });
    expect(vistas).toEqual([['a', '1/01/2026 12:00 AM', '10/01/2026 10:01 AM']]);
    expect(lote).toMatchObject({ solo_hueco: true });
    expect(lote.cobertura[0]).toMatchObject({ cubierta: true, queda_hasta_iso: null });
  });
});
