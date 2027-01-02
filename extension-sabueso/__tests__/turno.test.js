import { describe, expect, it } from 'vitest';
import { LIMITES } from '../limites.js';
import { PALABRAS_FIJAS, PALABRAS_ROTATIVAS } from '../lib/constantes.js';
import { palabrasDelTurno } from '../lib/palabras.js';
import { cerrarTurno, ejecutarTurno } from '../lib/turno.js';

const desde = new Date('2026-01-01T00:00:00-05:00');
const fila = (iso = '2026-01-10T10:00:00-05:00') => ({ publicacion_iso: iso, sin_identificador: false });
const conFilas = (hayVerMas, procesos = [fila()]) => ({ estado: 'filas', procesos, hayVerMas });

async function correr({
  buscar, verMas, preparar, palabras = ['a', 'b', 'c'], desdePorPalabra = {},
} = {}) {
  const registro = { buscar: [], verMas: 0, pausas: [], enVuelo: 0, maxEnVuelo: 0 };
  const uno = async (r) => {
    registro.maxEnVuelo = Math.max(registro.maxEnVuelo, ++registro.enVuelo);
    await Promise.resolve();
    registro.enVuelo--;
    return r;
  };
  const r = await ejecutarTurno({
    pagina: {
      preparar: preparar ?? (async () => ({ captcha: false, faltantes: [] })),
      buscar: (p, d) => {
        registro.buscar.push(p);
        return uno(buscar ? buscar(p, d) : conFilas(false));
      },
      verMas: () => {
        registro.verMas++;
        return uno(verMas ? verMas() : conFilas(true));
      },
    },
    palabras,
    desde,
    desdePorPalabra,
    dormir: async (ms) => registro.pausas.push(ms),
    turnoId: 't1',
  });
  // Un turno pausado por captcha se cierra como si nadie lo resolviera.
  const lote = r.pausado ? cerrarTurno(r.estado, 'captcha', new Date()) : r;
  return { lote, registro, pausado: !!r.pausado, estado: r.estado };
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
      {
        codigo: 'hueco', hueco: true, palabra: 'a', motivo: 'tope',
        desde_iso: '2026-01-01T00:00:00-05:00', fecha_mas_antigua_iso: '2026-01-10T10:00:00-05:00',
      },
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

describe('captcha: esperar y seguir', () => {
  const pagina = (buscar, verMas = async () => conFilas(false), reanudar = async () => ({ captcha: false, faltantes: [] })) => ({
    preparar: async () => ({ captcha: false, faltantes: [] }), reanudar, buscar, verMas,
  });
  const base = { palabras: ['a', 'b', 'c'], desde, dormir: async () => {}, turnoId: 't1' };
  const una = (p, n) => ({ ...fila(), id_secop: `${p}-${n}` });

  it('sigue con la palabra pendiente, sin repetir ni saltar, y el estado es serializable', async () => {
    const buscadas = [];
    let captcha = true;
    const buscar = async (p) => {
      buscadas.push(p);
      if (p === 'b' && captcha) return { estado: 'captcha' };
      return conFilas(false, [una(p, 1)]);
    };
    const uno = await ejecutarTurno({ ...base, pagina: pagina(buscar) });
    expect(uno).toMatchObject({ pausado: true, estado: { indice: 1, captchas: 1 } });
    captcha = false;
    const lote = await ejecutarTurno({ ...base, pagina: pagina(buscar), reanudar: structuredClone(uno.estado) });
    expect(buscadas).toEqual(['a', 'b', 'b', 'c']);
    expect(lote).toMatchObject({ ok: true, motivo: null, turno_id: 't1', captchas: 1 });
    expect(lote.palabras_usadas).toEqual(['a', 'b', 'c']);
    expect(lote.cobertura.every((c) => c.completa)).toBe(true);
    expect(lote.procesos.map((p) => p.id_secop)).toEqual(['a-1', 'b-1', 'c-1']);
    expect(lote.avisos).toEqual([]);
  });

  it('captcha en «Ver más»: no da páginas de más, no repite filas y conserva la fecha', async () => {
    let paginas = 1;
    let clics = 0;
    const filas = () => Array.from({ length: paginas }, (_, i) => una('a', i + 1));
    const buscar = async () => { paginas = 1; return conFilas(true, filas()); };
    const verMas = async () => {
      if (++clics === 3) return { estado: 'captcha' };
      paginas++;
      return conFilas(true, filas());
    };
    const p = { ...base, palabras: ['a'], pagina: pagina(buscar, verMas) };
    const uno = await ejecutarTurno(p);
    const lote = await ejecutarTurno({ ...p, reanudar: uno.estado });
    expect(clics).toBe(LIMITES.MAX_VER_MAS_POR_PALABRA);
    expect(lote.procesos.map((f) => f.id_secop)).toEqual(['a-1', 'a-2', 'a-3']);
    expect(lote.cobertura[0].completa).toBe(false);
    expect(aviso(lote, 'hueco')).toHaveLength(1);
  });

  it('el turno del hueco, reanudado, sigue buscando solo el tramo', async () => {
    const pedidos = [];
    let captcha = true;
    const buscar = async (p, d, hasta) => {
      pedidos.push([p, !!hasta]);
      if (captcha) return { estado: 'captcha' };
      return conFilas(false);
    };
    const huecos = { a: { desde_iso: '2026-01-05T08:00:00-05:00', hasta_iso: '2026-01-06T08:00:00-05:00' } };
    const uno = await ejecutarTurno({ ...base, palabras: ['a'], huecos, pagina: pagina(buscar) });
    captcha = false;
    const lote = await ejecutarTurno({
      ...base, palabras: ['a'], pagina: pagina(buscar), reanudar: structuredClone(uno.estado),
    });
    expect(pedidos).toEqual([['a', true], ['a', true]]);
    expect(lote).toMatchObject({ solo_hueco: true, ok: true });
    expect(lote.cobertura[0].cubierta).toBe(true);
  });

  it('al tercer captcha del turno ya no espera', async () => {
    const p = { ...base, pagina: pagina(async () => ({ estado: 'captcha' })) };
    const uno = await ejecutarTurno(p);
    const dos = await ejecutarTurno({ ...p, reanudar: uno.estado });
    expect(dos.pausado).toBe(true);
    const tres = await ejecutarTurno({ ...p, reanudar: dos.estado });
    expect(tres).toMatchObject({ ok: false, motivo: 'captcha', captchas: 3, palabras_usadas: ['a'] });
    expect(tres.cobertura[0].completa).toBe(false);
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
  // Hasta el 27-dic-2026 «todo en cero» era el motivo `turno_en_cero` y el
  // turno salía rojo como un captcha. Un sábado sin publicaciones no es una
  // falla: la página respondió y dijo que no hay nada.
  it('todo en cero NO es falla: es un turno sin novedades', async () => {
    const cero = await correr({ buscar: () => ({ estado: 'vacio' }) });
    expect(cero.lote).toMatchObject({ ok: true, motivo: null, sin_novedades: true, procesos: [] });
    const una = await correr({ buscar: (p) => (p === 'a' ? { estado: 'vacio' } : conFilas(false)) });
    expect(una.lote).toMatchObject({ ok: true, motivo: null, sin_novedades: false });
  });

  it('lo que SÍ es falla es no reconocer la estructura, y sigue en rojo', async () => {
    const { lote } = await correr({ buscar: () => ({ estado: 'estructura', faltantes: ['tabla'] }) });
    expect(lote.ok).toBe(false);
    expect(lote.motivo).toBe('estructura_cambiada');
    expect(lote.sin_novedades).toBe(false);
  });

  // ── Cobertura POR PALABRA (el hueco de las rotativas) ──────────────────
  describe('cobertura por palabra', () => {
    it('cada palabra se busca DESDE SU PROPIA fecha', async () => {
      const vistas = [];
      await correr({
        desdePorPalabra: { a: '2026-12-01T00:00:00-05:00' },
        buscar: (p, d) => { vistas.push([p, d]); return conFilas(false); },
      });
      // 'a' tiene registro propio; 'b' cae en la ventana de respaldo.
      expect(vistas[0][0]).toBe('a');
      expect(vistas[0][1]).not.toBe(vistas[1][1]);
    });

    it('una palabra vacía queda COMPLETA: la página respondió', async () => {
      const { lote } = await correr({ buscar: () => ({ estado: 'vacio' }) });
      expect(lote.cobertura.every((c) => c.completa)).toBe(true);
    });

    // Los resultados vienen del más nuevo al más viejo: con la fecha quieta, el
    // turno siguiente releería las mismas filas y el hueco no se cerraría nunca.
    it('al TOPE la palabra queda completa y el hueco queda dicho', async () => {
      const { lote } = await correr({ buscar: () => conFilas(true) });
      expect(lote.cobertura.every((c) => c.completa)).toBe(true);
      expect(aviso(lote, 'hueco').map((a) => a.palabra)).toEqual(['a', 'b', 'c']);
    });

    it('cortada por una FALLA, la palabra no queda completa', async () => {
      for (const estado of ['pendiente', 'captcha']) {
        const { lote } = await correr({
          palabras: ['a'], buscar: () => conFilas(true), verMas: () => ({ estado }),
        });
        expect(lote.cobertura[0].completa).toBe(false);
      }
    });

    it('cuenta las búsquedas lanzadas: un captcha antes de la primera deja cero', async () => {
      const antes = await correr({ buscar: () => ({ estado: 'captcha', sinBuscar: true }) });
      expect(antes.lote.busquedas).toBe(0);
      const despues = await correr({ buscar: () => ({ estado: 'captcha' }) });
      expect(despues.lote.busquedas).toBe(1);
    });

    it('la palabra que el turno nunca alcanzó no aparece en la cobertura', async () => {
      // Ausencia = no avanza. Es la misma garantía, dicha sin un campo más.
      const { lote } = await correr({
        buscar: (p) => (p === 'a' ? { estado: 'captcha' } : conFilas(false)),
      });
      expect(lote.cobertura.map((c) => c.palabra)).toEqual(['a']);
      expect(lote.cobertura[0].completa).toBe(false);
    });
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
