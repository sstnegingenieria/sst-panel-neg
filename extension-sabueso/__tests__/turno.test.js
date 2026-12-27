import { describe, expect, it } from 'vitest';
import { LIMITES } from '../limites.js';
import { PALABRAS_FIJAS, PALABRAS_ROTATIVAS } from '../lib/constantes.js';
import { palabrasDelTurno } from '../lib/palabras.js';
import { ejecutarTurno } from '../lib/turno.js';

const desde = new Date('2026-01-01T00:00:00-05:00');
const fila = (iso = '2026-01-10T10:00:00-05:00') => ({ publicacion_iso: iso, sin_identificador: false });
const conFilas = (hayVerMas, procesos = [fila()]) => ({ estado: 'filas', procesos, hayVerMas });

async function correr({ buscar, verMas, preparar, palabras = ['a', 'b', 'c'] } = {}) {
  const registro = { buscar: [], verMas: 0, pausas: [], enVuelo: 0, maxEnVuelo: 0 };
  const uno = async (r) => {
    registro.maxEnVuelo = Math.max(registro.maxEnVuelo, ++registro.enVuelo);
    await Promise.resolve();
    registro.enVuelo--;
    return r;
  };
  const lote = await ejecutarTurno({
    pagina: {
      preparar: preparar ?? (async () => ({ captcha: false, faltantes: [] })),
      buscar: (p) => {
        registro.buscar.push(p);
        return uno(buscar ? buscar(p) : conFilas(false));
      },
      verMas: () => {
        registro.verMas++;
        return uno(verMas ? verMas() : conFilas(true));
      },
    },
    palabras,
    desde,
    dormir: async (ms) => registro.pausas.push(ms),
    turnoId: 't1',
  });
  return { lote, registro };
}
const aviso = (lote, codigo) => lote.avisos.filter((a) => a.codigo === codigo);

describe('límites', () => {
  it('son los acordados y no se pueden cambiar', () => {
    expect(LIMITES).toEqual({
      MAX_TURNOS_DIA: 2, MAX_PALABRAS_TURNO: 10, MAX_VER_MAS_POR_PALABRA: 4, MAX_FICHAS_TURNO: 8,
      PAUSA_ENTRE_BUSQUEDAS_MS: 4000, PAUSA_ENTRE_FICHAS_MS: 5000,
      ESPERA_RESULTADOS_MS: 3500, MAX_ESPERA_RESULTADOS_MS: 15000,
    });
    expect(Object.isFrozen(LIMITES)).toBe(true);
  });
  it('máximo 10 palabras, secuencial, con pausa de 4 s', async () => {
    const palabras = Array.from({ length: 30 }, (_, i) => `p${i}`);
    const { registro, lote } = await correr({ palabras });
    expect(registro.buscar).toHaveLength(10);
    expect(registro.maxEnVuelo).toBe(1);
    expect(registro.pausas).toEqual(Array(9).fill(4000));
    expect(lote.palabras_usadas).toHaveLength(10);
  });
  it('máximo 4 «Ver más» por palabra y marca el hueco', async () => {
    const { registro, lote } = await correr({ palabras: ['a'], buscar: () => conFilas(true) });
    expect(registro.verMas).toBe(4);
    expect(aviso(lote, 'hueco')).toEqual([
      { codigo: 'hueco', hueco: true, palabra: 'a', fecha_mas_antigua_iso: '2026-01-10T10:00:00-05:00' },
    ]);
  });
  it('deja de pedir «Ver más» al alcanzar la fecha del último turno', async () => {
    const { registro, lote } = await correr({
      palabras: ['a'],
      buscar: () => conFilas(true),
      verMas: () => conFilas(true, [fila(), fila('2025-12-31T09:00:00-05:00')]),
    });
    expect(registro.verMas).toBe(1);
    expect(aviso(lote, 'hueco')).toEqual([]);
  });
});

describe('fallas', () => {
  it('captcha: se detiene, conserva lo leído y no reintenta', async () => {
    const { lote, registro } = await correr({
      buscar: (p) => (p === 'b' ? { estado: 'captcha' } : conFilas(false)),
    });
    expect(registro.buscar).toEqual(['a', 'b']);
    expect(lote).toMatchObject({ ok: false, motivo: 'captcha' });
    expect(lote.procesos).toHaveLength(1);
  });
  it('captcha al abrir: no busca nada', async () => {
    const { lote, registro } = await correr({ preparar: async () => ({ captcha: true, faltantes: [] }) });
    expect(registro.buscar).toEqual([]);
    expect(lote.motivo).toBe('captcha');
  });
  it('todo en cero es falla; una sola palabra en cero no', async () => {
    const cero = await correr({ buscar: () => ({ estado: 'vacio' }) });
    expect(cero.lote).toMatchObject({ ok: false, motivo: 'turno_en_cero', procesos: [] });
    const una = await correr({ buscar: (p) => (p === 'a' ? { estado: 'vacio' } : conFilas(false)) });
    expect(una.lote).toMatchObject({ ok: true, motivo: null });
  });
  it('campos faltantes: estructura_cambiada con los ids', async () => {
    const { lote, registro } = await correr({
      preparar: async () => ({ captcha: false, faltantes: ['txtDescription'] }),
    });
    expect(registro.buscar).toEqual([]);
    expect(lote.motivo).toBe('estructura_cambiada');
    expect(aviso(lote, 'estructura_cambiada')[0].ids_faltantes).toEqual(['txtDescription']);
  });
  it('filas irregulares detienen el turno', async () => {
    const { lote, registro } = await correr({ buscar: () => ({ ...conFilas(false), filasIrregulares: 1 }) });
    expect(registro.buscar).toEqual(['a']);
    expect(lote.motivo).toBe('estructura_cambiada');
  });
  it('sin respuesta o excepción: un solo intento', async () => {
    const lento = await correr({ buscar: () => ({ estado: 'pendiente' }) });
    expect(lento.registro.buscar).toEqual(['a']);
    expect(lento.lote.motivo).toBe('sin_respuesta');
    const roto = await correr({ buscar: () => { throw new Error('x'); } });
    expect(roto.registro.buscar).toEqual(['a']);
    expect(roto.lote.motivo).toBe('error_pagina');
  });
});

describe('palabras', () => {
  it('8 fijas + 2 rotativas en rotación estable', () => {
    const uno = palabrasDelTurno(undefined, 0);
    expect(uno.palabras).toEqual([...PALABRAS_FIJAS, 'torre', 'telecomunicaciones']);
    const vistas = [];
    let i = 0;
    for (let t = 0; t < 4; t++) {
      const r = palabrasDelTurno(undefined, i);
      vistas.push(...r.palabras.slice(8));
      i = r.siguienteIndice;
    }
    expect(vistas).toEqual([...PALABRAS_ROTATIVAS]);
    expect(i).toBe(0);
  });
  it('usa la lista del panel sin pasar de 10', () => {
    const muchas = Array.from({ length: 15 }, (_, i) => `p${i}`);
    expect(palabrasDelTurno({ palabras_fijas: muchas }).palabras).toHaveLength(10);
    expect(palabrasDelTurno({ palabras_fijas: ['solo'], palabras_rotativas: [] }).palabras).toEqual(['solo']);
  });
});
