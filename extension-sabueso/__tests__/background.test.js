// El service worker con un `chrome` falso: sin red y sin navegador.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { URL_BUSCADOR } from '../lib/constantes.js';

const SECOP = 'https://community.secop.gov.co/Public/x';
const PANEL = 'https://sst-panel-neg.vercel.app/';
const ids = Array.from({ length: 12 }, (_, i) => `CO1.NTC.${9000001 + i}`);

const almacen = () => {
  const datos = {};
  return {
    datos,
    get: async (k) => Object.fromEntries([k].flat().filter((c) => c in datos).map((c) => [c, structuredClone(datos[c])])),
    set: async (o) => void Object.assign(datos, structuredClone(o)),
    remove: async (k) => void delete datos[k],
  };
};

const local = almacen();
const session = almacen();
const cargas = [];
const alPanel = [];
const creadas = [];
let recibir;
let oprimir;
let alActualizar;

const respuestas = {
  detectarCaptcha: () => false,
  camposFaltantes: () => [],
  llenarBusqueda: () => ({ faltantes: [] }),
  estadoBusqueda: () => 'filas',
  leerPagina: () => ({
    procesos: ids.map((id) => ({ id_secop: id, publicacion_iso: null, sin_identificador: false })),
    filasIrregulares: 0, hayVerMas: false, filas: ids.length,
  }),
  leerFicha: (id) => ({ captcha: false, ficha: { id_secop: id } }),
};

globalThis.chrome = {
  runtime: { id: 'ext', getURL: (p) => p, onMessage: { addListener: (f) => { recibir = f; } } },
  storage: { local, session },
  action: { onClicked: { addListener: (f) => { oprimir = f; } } },
  scripting: {
    executeScript: async ({ args }) => [{ result: args.length === 3 ? respuestas[args[1]](args[2]) : undefined }],
  },
  tabs: {
    onUpdated: { addListener: (f) => { alActualizar = f; }, removeListener: () => {} },
    update: async (id, { url }) => {
      if (url) {
        cargas.push(url);
        queueMicrotask(() => alActualizar(id, { status: 'complete' }));
      }
    },
    create: async ({ url }) => { creadas.push(url); return { id: 9 }; },
    remove: async () => {},
    query: async () => [{ id: 2 }],
    sendMessage: async (id, m) => { if (m.tipo === 'al_panel') alPanel.push(m.mensaje); },
  },
};

async function turno() {
  let respuesta;
  recibir({ tipo: 'iniciar_turno' }, { id: 'ext', tab: { id: 1 }, url: SECOP }, (r) => { respuesta = r; });
  await vi.runAllTimersAsync();
  return respuesta;
}
async function delPanel(mensaje) {
  recibir({ tipo: 'del_panel', mensaje }, { id: 'ext', tab: { id: 2 }, url: PANEL }, () => {});
  await vi.runAllTimersAsync();
  return alPanel.at(-1);
}

describe('background', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ now: new Date('2026-12-27T10:00:00-05:00') });
    await import('../background.js');
  });
  afterAll(() => vi.useRealTimers());

  it('la ventana solo avanza cuando el panel acusa recibo', async () => {
    expect(await turno()).toMatchObject({ ok: true });
    const lote = alPanel.at(-1);
    expect(local.datos.ultimo_turno_iso).toBeUndefined();
    await delPanel({ type: 'NEG_SABUESO_ACUSE_V1', turno_id: lote.turno_id });
    expect(local.datos.ultimo_turno_iso).toBe(lote.iniciado_en_iso);
  });

  // El hueco de las palabras rotativas: la cobertura se guarda por palabra y
  // solo avanza la de las completas.
  it('el acuse guarda la cobertura de CADA palabra completa', () => {
    const lote = alPanel.at(-1);
    expect(lote.cobertura.length).toBeGreaterThan(0);
    const esperado = Object.fromEntries(
      lote.cobertura.filter((c) => c.completa).map((c) => [c.palabra, lote.iniciado_en_iso]),
    );
    expect(local.datos.desde_por_palabra).toEqual(esperado);
  });

  it('máximo 8 fichas por turno, sumando pedidos, y solo ids del lote', async () => {
    const turno_id = alPanel.at(-1).turno_id;
    const pedir = (lista) => delPanel({ type: 'NEG_SABUESO_PEDIR_FICHAS_V1', turno_id, ids: lista });
    cargas.length = 0;
    const uno = await pedir([...ids.slice(0, 5), 'CO1.NTC.1']);
    expect(uno.fichas).toHaveLength(5);
    expect(uno.no_leidas).toEqual(['CO1.NTC.1']);
    const dos = await pedir(ids.slice(5));
    expect(dos.fichas).toHaveLength(3);
    expect((await pedir(ids)).fichas).toEqual([]);
    expect(cargas).toHaveLength(8);
  });

  it('máximo 2 turnos por día; al día siguiente vuelve a contar', async () => {
    expect((await turno()).ok).toBe(true);
    cargas.length = 0;
    expect(await turno()).toMatchObject({ ok: false, motivo: 'limite_turnos_dia' });
    expect(cargas).toEqual([]);
    vi.setSystemTime(new Date('2026-12-28T08:00:00-05:00'));
    expect((await turno()).ok).toBe(true);
  });

  it('una palabra INCOMPLETA conserva su fecha vieja', async () => {
    // Quedan más páginas por ver: esa palabra no se cubrió entera, así que su
    // fecha no avanza y la próxima vez vuelve a buscar el mismo tramo.
    const antes = structuredClone(local.datos.desde_por_palabra);
    const previa = respuestas.leerPagina;
    respuestas.leerPagina = () => ({ ...previa(), hayVerMas: true });
    try {
      await turno();
      const lote = alPanel.at(-1);
      const incompletas = lote.cobertura.filter((c) => !c.completa).map((c) => c.palabra);
      expect(incompletas.length).toBeGreaterThan(0);
      await delPanel({ type: 'NEG_SABUESO_ACUSE_V1', turno_id: lote.turno_id });
      for (const p of incompletas) {
        expect(local.datos.desde_por_palabra[p]).toBe(antes[p]);
      }
    } finally {
      respuestas.leerPagina = previa;
    }
  });

  // Nadie tiene que abrir SECOP ni buscar a mano antes.
  it('el botón de la barra abre el buscador y aplica las palabras', async () => {
    vi.setSystemTime(new Date('2026-12-29T08:00:00-05:00'));
    cargas.length = 0;
    creadas.length = 0;
    const escritas = [];
    const previa = respuestas.llenarBusqueda;
    respuestas.llenarBusqueda = ({ palabra }) => { escritas.push(palabra); return previa(); };
    try {
      oprimir({ id: 1, url: 'https://example.com/' });
      oprimir({ id: 1, url: 'https://example.com/' }); // doble clic: un solo turno
      await vi.runAllTimersAsync();
    } finally {
      respuestas.llenarBusqueda = previa;
    }
    expect(creadas).toEqual(['about:blank']);
    expect(cargas).toEqual([URL_BUSCADOR]);
    expect(escritas).toEqual(alPanel.at(-1).palabras_usadas);
    expect(escritas.length).toBeGreaterThan(0);
  });

  it('en el buscador usa esa pestaña; sin cupo abre la página para explicarlo', async () => {
    creadas.length = 0;
    oprimir({ id: 1, url: URL_BUSCADOR });
    await vi.runAllTimersAsync();
    expect(creadas).toEqual([]);
    cargas.length = 0;
    oprimir({ id: 1, url: 'https://example.com/' });
    await vi.runAllTimersAsync();
    expect(cargas).toEqual([]);
    expect(creadas).toEqual([URL_BUSCADOR]);
    expect(session.datos.ultimo_resultado).toMatchObject({ motivo: 'limite_turnos_dia' });
  });
});
