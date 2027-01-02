// El captcha con una persona acompañando: el service worker espera y sigue.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_ESPERA_CAPTCHA_MS, URL_BUSCADOR } from '../lib/constantes.js';

const PANEL = 'https://sst-panel-neg.vercel.app/';
const PEDIDO = { id: 'ext', tab: { id: 1 }, url: 'https://community.secop.gov.co/Public/x' };

const almacen = () => {
  const datos = {};
  return {
    datos,
    get: async (k) => Object.fromEntries([k].flat().filter((c) => c in datos).map((c) => [c, structuredClone(datos[c])])),
    set: async (o) => void Object.assign(datos, structuredClone(o)),
    remove: async (k) => void delete datos[k],
    vaciar: () => Object.keys(datos).forEach((k) => delete datos[k]),
  };
};
const local = almacen();
const session = almacen();

let sitio;
let escuchas;
const alarmas = new Map();

const sitioNuevo = () => ({
  captcha: false,
  url: 'about:blank',
  formulario: true,
  palabra: null,
  paginas: 1,
  buscadas: [],
  clicsVerMas: 0,
  cargas: [],
  alPanel: [],
  alaPestana: [],
  limpiezas: 0,
  fichasLeidas: [],
  /** Cuándo pide captcha: (momento, dato) => boolean */
  pide: () => false,
});

const filas = () => Array.from({ length: sitio.paginas }, (_, i) => ({
  id_secop: `CO1.NTC.${sitio.palabra}-${i + 1}`, publicacion_iso: null, sin_identificador: false,
}));

const respuestas = {
  detectarCaptcha: () => sitio.captcha,
  camposFaltantes: () => (sitio.formulario ? [] : ['txtDescription']),
  limpiarFiltros: () => { sitio.limpiezas++; },
  llenarBusqueda: ({ palabra }) => { sitio.palabra = palabra; return { faltantes: [] }; },
  estadoBusqueda: () => (sitio.captcha ? 'captcha' : 'filas'),
  prepararVerMas: () => ({ hay: true, filas: sitio.paginas }),
  leerPagina: () => ({
    procesos: filas(), filasIrregulares: 0, hayVerMas: sitio.conVerMas === true, filas: sitio.paginas,
  }),
  leerFicha: (id) => {
    if (sitio.pide('ficha', id)) sitio.captcha = true;
    if (sitio.captcha) return { captcha: true };
    sitio.fichasLeidas.push(id);
    return { captcha: false, ficha: { id_secop: id } };
  },
};

function clic(selector) {
  if (selector === '#btnSearchButton') {
    sitio.paginas = 1;
    sitio.buscadas.push(sitio.palabra);
    if (sitio.pide('buscar', sitio.palabra)) sitio.captcha = true;
  } else {
    sitio.clicsVerMas++;
    if (sitio.pide('verMas', sitio.clicsVerMas)) sitio.captcha = true;
    else sitio.paginas++;
  }
}

const avisar = (evento, ...args) => escuchas[evento].slice().forEach((f) => f(...args));

function chromeFalso() {
  escuchas = { mensaje: [], actualizada: [], cerrada: [], alarma: [], icono: [] };
  const oyente = (evento) => ({
    addListener: (f) => escuchas[evento].push(f),
    removeListener: (f) => { escuchas[evento] = escuchas[evento].filter((g) => g !== f); },
  });
  globalThis.chrome = {
    runtime: { id: 'ext', getURL: (p) => p, onMessage: oyente('mensaje') },
    storage: { local, session },
    action: { onClicked: oyente('icono') },
    alarms: {
      onAlarm: oyente('alarma'),
      create: async (n, o) => void alarmas.set(n, o),
      clear: async (n) => void alarmas.delete(n),
    },
    scripting: {
      executeScript: async ({ args, files }) => {
        if (files) return [];
        if (args.length === 3) return [{ result: respuestas[args[1]](args[2]) }];
        clic(args[0]);
        return [{}];
      },
    },
    tabs: {
      onUpdated: oyente('actualizada'),
      onRemoved: oyente('cerrada'),
      get: async () => ({ url: sitio.url }),
      update: async (id, { url }) => {
        if (!url) return;
        sitio.url = url;
        sitio.formulario = url === URL_BUSCADOR;
        sitio.cargas.push(url);
        queueMicrotask(() => avisar('actualizada', id, { status: 'complete' }, { url }));
      },
      create: async () => ({ id: 9 }),
      remove: async () => {},
      query: async () => [{ id: 2 }],
      sendMessage: async (id, m) => {
        if (m.tipo === 'al_panel') sitio.alPanel.push(m.mensaje);
        else sitio.alaPestana.push(m);
      },
    },
  };
}

/** El service worker se duerme y despierta: memoria nueva, mismo almacenamiento. */
async function despertar() {
  vi.resetModules();
  chromeFalso();
  await import('../background.js');
}

async function mensaje(m, remitente = PEDIDO) {
  let respuesta;
  avisar('mensaje', m, remitente, (r) => { respuesta = r; });
  await vi.runAllTimersAsync();
  return respuesta;
}
const turno = () => mensaje({ tipo: 'iniciar_turno' });
const delPanel = (m) => mensaje({ tipo: 'del_panel', mensaje: m }, { id: 'ext', tab: { id: 2 }, url: PANEL });

/** La persona resuelve y SECOP vuelve a cargar el buscador en esa pestaña. */
async function resolver(tabId = 1, url = URL_BUSCADOR) {
  sitio.captcha = false;
  sitio.url = url;
  sitio.formulario = url === URL_BUSCADOR;
  avisar('actualizada', tabId, { status: 'complete' }, { url });
  await vi.runAllTimersAsync();
}

/** Pide captcha la primera vez que pase por cada punto dado. */
const una = (...puntos) => {
  const vistos = new Set();
  return (momento, dato) => {
    const k = `${momento}:${dato}`;
    if (!puntos.includes(k) || vistos.has(k)) return false;
    vistos.add(k);
    return true;
  };
};

const PALABRAS = ['mantenimiento', 'mejoramiento', 'construcción'];

describe('captcha con la persona presente', () => {
  beforeAll(() => vi.useFakeTimers({ now: new Date('2026-12-30T08:00:00-05:00') }));
  afterAll(() => vi.useRealTimers());
  beforeEach(async () => {
    vi.setSystemTime(new Date('2026-12-30T08:00:00-05:00'));
    local.vaciar();
    session.vaciar();
    alarmas.clear();
    sitio = sitioNuevo();
    local.datos.config_palabras = { palabras_fijas: PALABRAS, palabras_rotativas: [] };
    await despertar();
  });

  const lote = () => sitio.alPanel.at(-1);
  const completo = () => {
    expect(lote()).toMatchObject({ ok: true, motivo: null });
    expect(lote().palabras_usadas).toEqual(PALABRAS);
    expect(lote().cobertura.map((c) => c.completa)).toEqual([true, true, true]);
    expect(local.datos.turnos).toBe(1);
    expect(session.datos.turno_pausado).toBeUndefined();
    expect(alarmas.size).toBe(0);
  };

  it('antes de la primera palabra: espera sin tocar nada y sigue sin recargar', async () => {
    sitio.captcha = true;
    const r = await turno();
    expect(r).toMatchObject({ motivo: 'esperando_captcha', texto: 'SECOP pide un captcha. Resuélvelo y sigo solo.' });
    expect(sitio.buscadas).toEqual([]);
    expect(sitio.cargas).toEqual([URL_BUSCADOR]);
    expect(sitio.alPanel).toEqual([]);
    expect(sitio.alaPestana.some((m) => m.tipo === 'captcha')).toBe(true);
    await resolver();
    expect(sitio.buscadas).toEqual(PALABRAS);
    expect(sitio.cargas).toEqual([URL_BUSCADOR]);
    expect(sitio.limpiezas).toBe(1);
    completo();
  });

  it('a mitad del turno: la pendiente se busca otra vez y ninguna se salta', async () => {
    sitio.pide = una('buscar:mejoramiento');
    await turno();
    await resolver();
    expect(sitio.buscadas).toEqual(['mantenimiento', 'mejoramiento', 'mejoramiento', 'construcción']);
    completo();
  });

  it('en «Ver más»: sigue y no oprime más veces de las permitidas', async () => {
    local.datos.config_palabras = { palabras_fijas: ['obra'], palabras_rotativas: [] };
    sitio.conVerMas = true;
    sitio.pide = una('verMas:2');
    await turno();
    await resolver();
    expect(sitio.clicsVerMas).toBe(4);
    expect(lote().procesos).toHaveLength(3);
    expect(new Set(lote().procesos.map((p) => p.id_secop)).size).toBe(3);
  });

  it('dos captchas y los resuelve: el turno termina completo', async () => {
    sitio.pide = una('buscar:mantenimiento', 'buscar:construcción');
    await turno();
    await resolver();
    await resolver();
    completo();
    expect(lote().captchas).toBe(2);
  });

  it('al tercero entrega lo leído y no sigue solo', async () => {
    sitio.pide = (momento, dato) => momento === 'buscar' && dato === 'mejoramiento';
    await turno();
    await resolver();
    await resolver();
    expect(lote()).toMatchObject({ ok: false, motivo: 'captcha' });
    expect(lote().cobertura.map((c) => c.completa)).toEqual([true, false]);
    expect(lote().procesos).toHaveLength(1);
    expect(session.datos.turno_pausado).toBeUndefined();
    const hechas = sitio.buscadas.length;
    await resolver();
    expect(sitio.buscadas).toHaveLength(hechas);
    // Tras un captcha que cerró el turno no se abren fichas.
    const { turno_id, procesos } = lote();
    await delPanel({ type: 'NEG_SABUESO_PEDIR_FICHAS_V1', turno_id, ids: [procesos[0].id_secop] });
    expect(lote()).toMatchObject({ fichas: [] });
    expect(sitio.fichasLeidas).toEqual([]);
  });

  async function vencer() {
    vi.setSystemTime(Date.now() + MAX_ESPERA_CAPTCHA_MS);
    avisar('alarma', { name: 'captcha' });
    await vi.runAllTimersAsync();
  }

  it('nadie lo resuelve en 15 minutos: entrega lo leído y queda el turno gastado', async () => {
    sitio.pide = una('buscar:mejoramiento');
    await turno();
    expect(alarmas.get('captcha').when).toBe(session.datos.turno_pausado.en + MAX_ESPERA_CAPTCHA_MS);
    await vencer();
    expect(lote()).toMatchObject({ ok: false, motivo: 'captcha' });
    expect(lote().procesos).toHaveLength(1);
    expect(local.datos.turnos).toBe(1);
    expect(session.datos.turno_pausado).toBeUndefined();
    // Un lote cortado no mueve fechas.
    await delPanel({ type: 'NEG_SABUESO_ACUSE_V1', turno_id: lote().turno_id });
    expect(local.datos.desde_por_palabra).toBeUndefined();
  });

  it('nadie lo resuelve antes de la primera búsqueda: el turno no se cobra y no hay pausa', async () => {
    sitio.captcha = true;
    await turno();
    await vencer();
    expect(sitio.alPanel).toEqual([]);
    expect(local.datos.turnos).toBe(0);
    expect(session.datos.ultimo_resultado.motivo).toBe('captcha_sin_resolver');
    sitio.captcha = false;
    expect(await turno()).toMatchObject({ ok: true });
  });

  it('pestaña cerrada durante el captcha: entrega lo leído', async () => {
    sitio.pide = una('buscar:mejoramiento');
    await turno();
    avisar('cerrada', 5);
    await vi.runAllTimersAsync();
    expect(sitio.alPanel).toEqual([]);
    avisar('cerrada', 1);
    await vi.runAllTimersAsync();
    expect(lote()).toMatchObject({ motivo: 'captcha' });
    expect(session.datos.turno_pausado).toBeUndefined();
  });

  it('dormido y despierto: retoma desde el almacenamiento', async () => {
    sitio.pide = una('buscar:mejoramiento');
    await turno();
    await despertar();
    await resolver();
    expect(sitio.buscadas).toEqual(['mantenimiento', 'mejoramiento', 'mejoramiento', 'construcción']);
    completo();
  });

  it('el botón y el ícono continúan; si el captcha sigue, no hacen nada', async () => {
    sitio.pide = una('buscar:mejoramiento', 'buscar:construcción');
    await turno();
    expect(await mensaje({ tipo: 'continuar' })).toMatchObject({ motivo: 'esperando_captcha' });
    expect((await mensaje({ tipo: 'estado' })).esperando).toContain('captcha');
    expect(await turno()).toMatchObject({ motivo: 'esperando_captcha' });
    expect(await mensaje({ tipo: 'enviar_visible' })).toMatchObject({ motivo: 'esperando_captcha' });
    expect(sitio.buscadas).toHaveLength(2);
    sitio.captcha = false;
    await mensaje({ tipo: 'continuar' });
    sitio.captcha = false;
    avisar('icono', { id: 7, url: 'https://example.com/' });
    await vi.runAllTimersAsync();
    completo();
  });

  it('si al resolver SECOP no deja el formulario, carga el buscador', async () => {
    sitio.captcha = true;
    await turno();
    await resolver(1, 'https://community.secop.gov.co/Public/otra');
    expect(sitio.cargas).toEqual([URL_BUSCADOR, URL_BUSCADOR]);
    completo();
  });

  it('en fichas: sigue con la pendiente, dentro del cupo, y responde una sola vez', async () => {
    await turno();
    const { turno_id, procesos } = lote();
    const ids = procesos.map((p) => p.id_secop);
    sitio.pide = una(`ficha:${ids[1]}`);
    sitio.alPanel.length = 0;
    await delPanel({ type: 'NEG_SABUESO_PEDIR_FICHAS_V1', turno_id, ids });
    expect(sitio.alPanel).toEqual([]);
    expect(session.datos.turno_pausado.fase).toBe('fichas');
    await despertar();
    await resolver(9);
    expect(sitio.fichasLeidas).toEqual(ids);
    expect(sitio.alPanel).toHaveLength(1);
    expect(lote()).toMatchObject({ ok: true, motivo: null, no_leidas: [] });
    expect(session.datos.fichas.leidas).toEqual(ids);
  });

  it('en fichas, si nadie resuelve, responde con las que alcanzó', async () => {
    await turno();
    const { turno_id, procesos } = lote();
    const ids = procesos.map((p) => p.id_secop);
    sitio.pide = una(`ficha:${ids[1]}`);
    await delPanel({ type: 'NEG_SABUESO_PEDIR_FICHAS_V1', turno_id, ids });
    await vencer();
    expect(lote()).toMatchObject({ ok: false, motivo: 'captcha', no_leidas: ids.slice(1) });
    expect(lote().fichas).toHaveLength(1);
  });

  it('en automático también sigue, y el lote y las fichas sobreviven al navegador', async () => {
    local.datos.modo_automatico = true;
    sitio.pide = una('buscar:mejoramiento');
    await turno();
    await resolver();
    completo();
    expect(local.datos.lote_pendiente.procesos).toHaveLength(3);
    const { turno_id, procesos } = lote();
    const ids = procesos.map((p) => p.id_secop);
    sitio.pide = una(`ficha:${ids[1]}`);
    await delPanel({ type: 'NEG_SABUESO_PEDIR_FICHAS_V1', turno_id, ids });
    await resolver(9);
    expect(lote()).toMatchObject({ ok: true, no_leidas: [] });
    expect(Object.keys(local.datos.fichas.resultados)).toEqual(ids);
  });

  it('borra la pausa que dejó la versión anterior', async () => {
    local.datos.pausa_hasta = Date.now() + 3600000;
    await despertar();
    await vi.runAllTimersAsync();
    expect(local.datos.pausa_hasta).toBeUndefined();
  });
});
