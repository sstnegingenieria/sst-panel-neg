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
  prepararVerMas: () => ({ hay: false, filas: ids.length }),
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

  it('una palabra que llega al tope de «Ver más» avanza su fecha y avisa el hueco', async () => {
    const previa = respuestas.leerPagina;
    respuestas.leerPagina = () => ({ ...previa(), hayVerMas: true });
    try {
      await turno();
      const lote = alPanel.at(-1);
      expect(lote.avisos.filter((a) => a.codigo === 'hueco').length).toBeGreaterThan(0);
      await delPanel({ type: 'NEG_SABUESO_ACUSE_V1', turno_id: lote.turno_id });
      for (const c of lote.cobertura) {
        expect(local.datos.desde_por_palabra[c.palabra]).toBe(lote.iniciado_en_iso);
      }
    } finally {
      respuestas.leerPagina = previa;
    }
  });

  it('el segundo turno del día busca solo el hueco, sin mover fechas ni rotación', async () => {
    vi.setSystemTime(new Date('2026-12-28T15:00:00-05:00'));
    const hasta = '2026-12-27T09:00:00-05:00';
    local.datos.dia = '2026-12-28';
    local.datos.turnos = 1;
    local.datos.huecos = { obra: { desde_iso: '2026-12-25T10:00:00-05:00', hasta_iso: hasta } };
    const { desde_por_palabra, ultimo_turno_iso, rotacion } = structuredClone(local.datos);
    const vistas = [];
    const previa = respuestas.llenarBusqueda;
    respuestas.llenarBusqueda = (a) => { vistas.push([a.palabra, a.hasta]); return previa(); };
    try {
      await turno();
    } finally {
      respuestas.llenarBusqueda = previa;
    }
    expect(vistas).toEqual([['obra', '27/12/2026 9:01 AM']]);
    const lote = alPanel.at(-1);
    expect(lote.solo_hueco).toBe(true);
    // Sin acuse el hueco sigue ahí.
    expect(local.datos.huecos.obra.hasta_iso).toBe(hasta);
    await delPanel({ type: 'NEG_SABUESO_ACUSE_V1', turno_id: lote.turno_id });
    expect(local.datos.huecos).toEqual({});
    expect(local.datos).toMatchObject({ desde_por_palabra, ultimo_turno_iso, rotacion });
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

  async function alBuscador(tipo) {
    let respuesta;
    recibir({ tipo }, { id: 'ext', tab: { id: 1 }, url: SECOP }, (r) => { respuesta = r; });
    await vi.runAllTimersAsync();
    return respuesta;
  }

  it('captcha antes de la primera búsqueda: no cuenta el turno y queda en pausa 2 horas', async () => {
    vi.setSystemTime(new Date('2026-12-30T08:00:00-05:00'));
    const { turnos = 0, dia, rotacion } = local.datos;
    const hoy = dia === '2026-12-30' ? turnos : 0;
    const previa = respuestas.detectarCaptcha;
    respuestas.detectarCaptcha = () => true;
    cargas.length = 0;
    const entregados = alPanel.length;
    let r;
    try {
      r = await turno();
    } finally {
      respuestas.detectarCaptcha = previa;
    }
    expect(r).toMatchObject({ ok: false, motivo: 'pausa_captcha' });
    expect(r.texto).toContain('hasta las 10:00');
    expect(local.datos.turnos).toBe(hoy);
    expect(local.datos.rotacion).toBe(rotacion);
    expect(alPanel).toHaveLength(entregados);
    // En pausa no se abre nada, ni aunque el captcha ya esté resuelto.
    cargas.length = 0;
    vi.setSystemTime(new Date('2026-12-30T09:59:00-05:00'));
    expect(await turno()).toMatchObject({ motivo: 'pausa_captcha' });
    expect(cargas).toEqual([]);
    expect((await alBuscador('estado')).pausa).toContain('10:00');
  });

  it('en pausa, «Enviar lo que veo» sí entrega, sin contar turno ni mover fechas', async () => {
    await delPanel({ type: 'NEG_SABUESO_ACUSE_V1', turno_id: alPanel.at(-1).turno_id });
    const antes = structuredClone(local.datos);
    respuestas.leerEnPantalla = () => ({
      captcha: false, filasIrregulares: 0,
      procesos: [{ id_secop: ids[0], publicacion_iso: null, sin_identificador: false }],
    });
    cargas.length = 0;
    expect(await alBuscador('enviar_visible')).toMatchObject({ ok: true, procesos: 1 });
    const lote = alPanel.at(-1);
    expect(lote).toMatchObject({ manual: true, ok: true, cobertura: [], palabras_usadas: [] });
    await delPanel({ type: 'NEG_SABUESO_ACUSE_V1', turno_id: lote.turno_id });
    expect(local.datos).toEqual(antes);
    expect(cargas).toEqual([]);
    expect(await delPanel({ type: 'NEG_SABUESO_PEDIR_FICHAS_V1', turno_id: lote.turno_id, ids: [ids[0]] }))
      .toMatchObject({ fichas: [] });
    expect(cargas).toEqual([]);
  });

  it('enviar a mano con un lote sin acusar lo SUMA, no lo reemplaza', async () => {
    const fila = (id) => ({ id_secop: id, publicacion_iso: null, sin_identificador: false });
    const ver = (lista) => ({ captcha: false, filasIrregulares: 0, procesos: lista.map(fila) });
    respuestas.leerEnPantalla = () => ver([ids[0]]);
    await alBuscador('enviar_visible');
    const primero = alPanel.at(-1);
    respuestas.leerEnPantalla = () => ver([ids[0], ids[1]]);
    await alBuscador('enviar_visible');
    const lote = alPanel.at(-1);
    expect(lote.turno_id).toBe(primero.turno_id);
    expect(lote.procesos.map((p) => p.id_secop)).toEqual([ids[0], ids[1]]);
    expect(lote.agregadas_a_mano).toBe(1);
    await delPanel({ type: 'NEG_SABUESO_ACUSE_V1', turno_id: lote.turno_id });
  });

  it('sin filas a la vista, dice qué hacer y no entrega nada', async () => {
    const entregados = alPanel.length;
    respuestas.leerEnPantalla = () => ({ captcha: false, filasIrregulares: 0, procesos: [] });
    const r = await alBuscador('enviar_visible');
    expect(r).toMatchObject({ ok: false, motivo: 'sin_filas' });
    expect(r.texto).toContain('busca primero');
    expect(alPanel).toHaveLength(entregados);
  });

  describe('cuando el panel dice que guarda solo', () => {
    const enSecop = [];
    let envioOriginal;
    let pestanas;

    beforeAll(async () => {
      vi.setSystemTime(new Date('2027-01-05T08:00:00-05:00'));
      envioOriginal = chrome.tabs.sendMessage;
      chrome.tabs.sendMessage = async (id, m) => {
        if (m.tipo === 'al_panel') alPanel.push(m.mensaje); else enSecop.push(m);
      };
      await delPanel({ type: 'NEG_SABUESO_PANEL_LISTO_V1', automatico: true });
    });
    afterAll(() => { chrome.tabs.sendMessage = envioOriginal; });

    const lineas = () => enSecop.filter((m) => m.tipo === 'linea').map((m) => m.texto);

    it('la persona se queda en SECOP y no ve cifras', async () => {
      pestanas = [];
      const activar = chrome.tabs.update;
      chrome.tabs.update = async (id, cambios) => {
        if (cambios.active && !cambios.url) pestanas.push(id);
        return activar(id, cambios);
      };
      const r = await turno();
      chrome.tabs.update = activar;
      expect(r.linea).toMatchObject({ texto: 'Buscando…', ocupado: true });
      expect(r.linea.si_no_llega).toContain('Abre el panel');
      expect(pestanas).toEqual([]);
      expect(enSecop.filter((m) => m.tipo === 'progreso').at(-1).automatico).toBe(true);
    });

    it('el lote espera aunque se cierre el navegador, y «Listo» sale con el acuse', async () => {
      const lote = alPanel.at(-1);
      expect(local.datos.lote_pendiente.turno_id).toBe(lote.turno_id);
      expect(session.datos.lote_pendiente).toBeUndefined();
      await delPanel({ type: 'NEG_SABUESO_GUARDADO_V1', turno_id: lote.turno_id, estado: 'guardando' });
      expect(lineas().at(-1)).toBe('Buscando…');
      await delPanel({ type: 'NEG_SABUESO_ACUSE_V1', turno_id: lote.turno_id, leidos: lote.procesos.length });
      expect(lineas().at(-1)).toBe('Listo.');
      expect(local.datos.lote_pendiente).toBeUndefined();
      expect(local.datos.ultimo_turno_iso).toBe(lote.iniciado_en_iso);
    });

    it('si no se pudo guardar, el lote sigue pendiente y dice qué hacer', async () => {
      vi.setSystemTime(new Date('2027-01-06T08:00:00-05:00'));
      await turno();
      const lote = alPanel.at(-1);
      await delPanel({ type: 'NEG_SABUESO_GUARDADO_V1', turno_id: lote.turno_id, estado: 'sin_guardar' });
      expect(lineas().at(-1)).toContain('Recarga la pestaña del panel');
      expect(local.datos.lote_pendiente.turno_id).toBe(lote.turno_id);
      // Un acuse de cuando el lote tenía menos filas no lo borra.
      await delPanel({ type: 'NEG_SABUESO_ACUSE_V1', turno_id: lote.turno_id, leidos: 1 });
      expect(local.datos.lote_pendiente.turno_id).toBe(lote.turno_id);
    });

    it('las fichas ya leídas se vuelven a contestar sin abrirlas otra vez', async () => {
      const turno_id = alPanel.at(-1).turno_id;
      const pedir = () => delPanel({ type: 'NEG_SABUESO_PEDIR_FICHAS_V1', turno_id, ids: ids.slice(0, 2) });
      expect((await pedir()).fichas).toHaveLength(2);
      cargas.length = 0;
      expect((await pedir()).fichas).toHaveLength(2);
      expect(cargas).toEqual([]);
    });

    it('si el panel vuelve al modo de revisión, la extensión también', async () => {
      await delPanel({ type: 'NEG_SABUESO_PANEL_LISTO_V1', automatico: false });
      expect(local.datos.modo_automatico).toBe(false);
    });
  });

  it('el primer turno busca 2 días atrás', async () => {
    const { DIAS_PRIMER_TURNO } = await import('../lib/constantes.js');
    expect(DIAS_PRIMER_TURNO).toBe(2);
  });
});
