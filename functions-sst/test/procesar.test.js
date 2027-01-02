// @vitest-environment node
const { PDFDocument } = require('pdf-lib');
const { procesar } = require('../lib/procesar');
const { sha256 } = require('../lib/evaluar');
const { almacenFalso, dbFalsa, BUCKET, BORRAR } = require('./dobles');
const { apertura, soloCierre, completo, pdf, TITULO } = require('./sinteticos');

const ID = 'form1';
const ruta = (nombre, id = ID) => `pdfs/obra1/user1/${id}/${nombre}.pdf`;

/** Un permiso cerrado como lo deja la app del parche #7. */
async function permiso({ bytesApertura, bytesCierre, ...extra } = {}) {
  const almacen = almacenFalso();
  const a = almacen.subir(ruta('apertura_1'), bytesApertura ?? await apertura());
  const c = almacen.subir(ruta('cierre_2'), bytesCierre ?? await soloCierre());
  const db = dbFalsa({
    [ID]: {
      tipo: 'permiso_alturas',
      pdf_url: a.url,
      pdf_storage_path: a.ruta,
      pdf_apertura_url: a.url,
      pdf_apertura_storage_path: a.ruta,
      pdf_cierre_url: c.url,
      pdf_cierre_storage_path: c.ruta,
      revision_sst: { estado: 'pendiente' },
      ...extra,
    },
  });
  let reloj = 0;
  const correr = (masAlmacen = almacen) => procesar({
    id: ID, db, almacen: masAlmacen, bucket: BUCKET, fecha: () => ++reloj, borrar: BORRAR,
  });
  const creado = (o) => almacen.objetos.get(o.ruta).creado;
  return { almacen, db, a, c, correr, creado, doc: () => db.datos.get(ID) };
}

const paginas = async (bytes) => (await PDFDocument.load(bytes)).getPageCount();

describe('unión', () => {
  it('une apertura y cierre, copia los originales y enlaza sin tocar pdf_url ni revision_sst', async () => {
    const p = await permiso();
    const antes = p.doc();
    expect(await p.correr()).toEqual({ enlazado: true, razon: 'unificado' });
    const d = p.doc();
    expect(d.unificacion).toMatchObject({
      estado: 'ok',
      motivo: null,
      version_algoritmo: 1,
      apertura: { url: p.a.url, storage_path: p.a.ruta, paginas: 3 },
      cierre: { url: p.c.url, storage_path: p.c.ruta, paginas: 1, es_completo: false, paginas_usadas: [1] },
    });
    const carpeta = `permisos_unificados/${ID}/${d.unificacion.clave}`;
    expect(d.pdf_unificado_storage_path).toBe(`${carpeta}/unificado.pdf`);
    const unificado = p.almacen.objetos.get(d.pdf_unificado_storage_path);
    expect(await paginas(unificado.bytes)).toBe(4);
    expect(d.pdf_unificado_sha256).toBe(sha256(unificado.bytes));
    expect(d.pdf_unificado_url).toContain(`token=${unificado.token}`);
    expect(sha256(p.almacen.objetos.get(`${carpeta}/apertura.pdf`).bytes)).toBe(d.unificacion.apertura.sha256);
    expect(sha256(p.almacen.objetos.get(`${carpeta}/cierre.pdf`).bytes)).toBe(d.unificacion.cierre.sha256);
    expect(d.pdf_url).toBe(antes.pdf_url);
    expect(d.revision_sst).toEqual(antes.revision_sst);
    expect(Object.keys(p.db.escrituras[0].campos).sort()).toEqual(
      ['pdf_unificado_sha256', 'pdf_unificado_storage_path', 'pdf_unificado_url', 'unificacion'],
    );
  });

  it('cierre de la app anterior reparado (documento completo): anexa solo las páginas de cierre', async () => {
    const p = await permiso({
      bytesApertura: await apertura('A', '— PENDIENTE', 5),
      bytesCierre: await completo('V', 4),
    });
    expect((await p.correr()).razon).toBe('unificado');
    const d = p.doc();
    expect(d.unificacion.cierre).toMatchObject({ es_completo: true, paginas: 4, paginas_usadas: [4] });
    expect(await paginas(p.almacen.objetos.get(d.pdf_unificado_storage_path).bytes)).toBe(6);
  });

  it('idempotente: la segunda pasada (la de su propia escritura) no escribe nada', async () => {
    const p = await permiso();
    await p.correr();
    const objetos = p.almacen.objetos.size;
    expect(await p.correr()).toEqual({ enlazado: false, razon: 'ya_unificado' });
    p.db.cambiar(ID, { revision_sst: { estado: 'aprobado' }, versiones_cierre: [{ pdf_url: 'otro' }] });
    expect((await p.correr()).razon).toBe('ya_unificado');
    expect(p.db.escrituras).toHaveLength(1);
    expect(p.almacen.objetos.size).toBe(objetos);
  });

  it('un cierre distinto vuelve a unir y guarda la versión anterior', async () => {
    const p = await permiso();
    await p.correr();
    const primera = p.doc();
    const nuevo = p.almacen.subir(ruta('cierre_9'), await completo('V', 3));
    p.db.cambiar(ID, { pdf_cierre_url: nuevo.url, pdf_cierre_storage_path: nuevo.ruta });
    expect((await p.correr()).razon).toBe('unificado');
    const d = p.doc();
    expect(d.unificacion.clave).not.toBe(primera.unificacion.clave);
    expect(d.unificacion_historial).toEqual([{
      ...primera.unificacion,
      pdf_unificado_url: primera.pdf_unificado_url,
      pdf_unificado_storage_path: primera.pdf_unificado_storage_path,
      pdf_unificado_sha256: primera.pdf_unificado_sha256,
    }]);
    // El anterior sigue en Storage.
    expect(p.almacen.objetos.has(primera.pdf_unificado_storage_path)).toBe(true);
  });

  it('carrera: si las rutas cambian mientras une, no enlaza', async () => {
    const p = await permiso();
    // Corrección hecha ANTES de cerrar que llega mientras se une.
    const nueva = p.almacen.subir(ruta('apertura_3'), await apertura('corregida'), 'tk', p.creado(p.a) + 1);
    const lento = Object.assign(Object.create(p.almacen), {
      crear: async (r, bytes, o) => {
        p.db.cambiar(ID, { pdf_apertura_url: nueva.url, pdf_apertura_storage_path: nueva.ruta, pdf_url: nueva.url });
        return p.almacen.crear(r, bytes, o);
      },
    });
    expect(await p.correr(lento)).toEqual({ enlazado: false, razon: 'fuentes_cambiaron' });
    expect(p.db.escrituras).toHaveLength(0);
    // El evento de la corrección sí la une.
    expect((await p.correr()).razon).toBe('unificado');
    expect(p.doc().unificacion.apertura.storage_path).toBe(nueva.ruta);
  });

  it('si el unificado ya estaba guardado (412), enlaza el que hay, con su SHA y su token', async () => {
    const p = await permiso();
    await p.correr();
    const { pdf_unificado_storage_path: destino, pdf_unificado_url: url } = p.doc();
    const guardado = Buffer.concat([p.almacen.objetos.get(destino).bytes, Buffer.from('\n% previo')]);
    p.almacen.objetos.get(destino).bytes = guardado;
    p.db.cambiar(ID, { unificacion: BORRAR, pdf_unificado_url: BORRAR, pdf_unificado_sha256: BORRAR });
    expect((await p.correr()).razon).toBe('unificado');
    expect(p.doc().pdf_unificado_sha256).toBe(sha256(guardado));
    expect(p.doc().pdf_unificado_url).toBe(url);
  });

  it('un fallo transitorio se propaga para reintentar, sin escribir', async () => {
    const p = await permiso();
    const caido = Object.assign(Object.create(p.almacen), {
      metadata: async () => { throw Object.assign(new Error('503'), { code: 503 }); },
    });
    await expect(p.correr(caido)).rejects.toThrow('503');
    expect(p.db.escrituras).toHaveLength(0);
  });
});

describe('revisar', () => {
  const marcado = async (p, motivo) => {
    expect(await p.correr()).toEqual({ enlazado: true, razon: motivo });
    const d = p.doc();
    expect(d.unificacion).toMatchObject({ estado: 'revisar', motivo, clave: null });
    expect(d.pdf_unificado_url).toBeUndefined();
    expect([...p.almacen.objetos.keys()].some((k) => k.startsWith('permisos_unificados/'))).toBe(false);
    // Sin bucle: su propia escritura no vuelve a escribir.
    expect((await p.correr()).enlazado).toBe(false);
    expect(p.db.escrituras).toHaveLength(1);
    return d;
  };

  it('sin apertura no une nada', async () => {
    const p = await permiso({ pdf_apertura_url: null, pdf_apertura_storage_path: null });
    await marcado(p, 'falta_apertura');
  });

  it('cierre de app vieja (cerrado sin pdf_cierre_url): solo marca', async () => {
    for (const extra of [{ fecha_cierre_servidor: 1 }, { data: { fase_permiso: 'completado' } }]) {
      const p = await permiso({ pdf_cierre_url: null, pdf_cierre_storage_path: null, ...extra });
      await marcado(p, 'cierre_app_anterior');
      // Solo abre pdf_url (una vez) para saber si está cortado; `marcado` corre dos.
      expect(p.almacen.lecturas).toEqual([p.a.ruta, p.a.ruta]);
    }
  });

  it('un permiso todavía abierto no se toca', async () => {
    const p = await permiso({ pdf_cierre_url: null, pdf_cierre_storage_path: null });
    expect(await p.correr()).toEqual({ enlazado: false, razon: 'sin_cierre' });
    expect(p.db.escrituras).toHaveLength(0);
  });

  it('otro tipo de formulario no se toca', async () => {
    const p = await permiso({ tipo: 'ats' });
    expect(await p.correr()).toEqual({ enlazado: false, razon: 'no_es_permiso' });
    expect(p.almacen.lecturas).toEqual([]);
  });

  it('documento completo ambiguo (el cierre comparte página)', async () => {
    const p = await permiso({
      bytesCierre: await pdf([[[690, 'datos']], [[690, 'fila'], [650, TITULO]]]),
    });
    const d = await marcado(p, 'cierre_completo_ambiguo');
    expect(d.unificacion.detalle).toBe('titulo_comparte_pagina');
  });

  it('cierre que no trae sección de cierre', async () => {
    const p = await permiso({ bytesCierre: await apertura('otra') });
    await marcado(p, 'cierre_completo_ambiguo');
  });

  it('apertura que ya trae el cierre: no se duplica', async () => {
    const p = await permiso({ bytesApertura: await completo() });
    await marcado(p, 'falta_apertura');
  });

  it.each([
    ['de otro formulario', ruta('x', 'otro')],
    ['fuera de pdfs/', 'documentos/u/form1/x.pdf'],
    ['con salto de carpeta', 'pdfs/o/../form1/x.pdf'],
  ])('ruta maliciosa (%s): no se lee nada', async (_n, mala) => {
    const p = await permiso();
    const subido = p.almacen.subir(mala, await soloCierre());
    p.db.cambiar(ID, { pdf_cierre_url: subido.url, pdf_cierre_storage_path: subido.ruta });
    await marcado(p, 'ruta_invalida');
    expect(p.almacen.lecturas).toEqual([]);
  });

  it('URL que no coincide con la ruta, o de otro bucket', async () => {
    for (const url of [
      'https://firebasestorage.googleapis.com/v0/b/otro/o/pdfs%2Fobra1%2Fuser1%2Fform1%2Fcierre_2.pdf?alt=media',
      'https://malo.test/cierre.pdf',
    ]) {
      const p = await permiso({ pdf_cierre_url: url });
      p.db.cambiar(ID, { pdf_url: p.a.url });
      await marcado(p, 'ruta_invalida');
      expect(p.almacen.lecturas).toEqual([]);
    }
  });

  it('origen inexistente', async () => {
    const p = await permiso();
    p.almacen.objetos.delete(p.c.ruta);
    const d = await marcado(p, 'origen_no_encontrado');
    expect(d.unificacion.detalle).toBe('cierre');
  });

  it('PDF ilegible', async () => {
    const p = await permiso({ bytesCierre: Buffer.from('esto no es un pdf') });
    await marcado(p, 'pdf_ilegible');
  });

  it('origen de más de 25 MB', async () => {
    const p = await permiso({ bytesCierre: Buffer.alloc(25 * 1024 * 1024 + 1) });
    const d = await marcado(p, 'pdf_ilegible');
    expect(d.unificacion.detalle).toBe('cierre_supera_25MB');
  });

  it('pdf_url ajeno: marca, y al volver a la apertura une', async () => {
    const p = await permiso();
    // Anterior al cierre: puede haber algo más nuevo que lo que se uniría.
    const otro = p.almacen.subir(ruta('correccion_vieja'), await completo(), 'tk', p.creado(p.c) - 1);
    p.db.cambiar(ID, { pdf_url: otro.url });
    await marcado(p, 'pdf_url_ajeno');
    p.db.cambiar(ID, { pdf_url: p.a.url });
    expect((await p.correr()).razon).toBe('unificado');
  });

  it('de ok a revisar: retira el unificado y lo deja en el historial', async () => {
    const p = await permiso();
    await p.correr();
    const primera = p.doc();
    const mala = p.almacen.subir(ruta('cierre_9'), Buffer.from('roto'));
    p.db.cambiar(ID, { pdf_cierre_url: mala.url, pdf_cierre_storage_path: mala.ruta });
    expect((await p.correr()).razon).toBe('pdf_ilegible');
    const d = p.doc();
    expect(d.pdf_unificado_url).toBeUndefined();
    expect(d.pdf_unificado_sha256).toBeUndefined();
    expect(d.unificacion_historial[0].pdf_unificado_url).toBe(primera.pdf_unificado_url);
  });
});

describe('siempre la apertura original', () => {
  /** La app (o un arreglo posterior) puso otra apertura y dejó la anterior en versiones. */
  async function reemplazar(p, { antesDelCierre, motivo = 'reemplazada_por_correccion', marcas = {} }) {
    const nueva = p.almacen.subir(
      ruta('apertura_5'),
      await apertura('nueva', '— EN DOCUMENTO APARTE', 5),
      'tk',
      antesDelCierre ? p.creado(p.c) - 1 : p.creado(p.c) + 60000,
    );
    p.db.cambiar(ID, {
      pdf_url: nueva.url,
      pdf_apertura_url: nueva.url,
      pdf_apertura_storage_path: nueva.ruta,
      versiones_apertura: [{ pdf_url: p.a.url, pdf_storage_path: p.a.ruta, motivo, ...marcas }],
    });
    return nueva;
  }
  const paginasUnidas = async (p) => paginas(p.almacen.objetos.get(p.doc().pdf_unificado_storage_path).bytes);

  it('refirmada DESPUÉS del cierre: usa la original y lo deja registrado', async () => {
    const p = await permiso();
    const nueva = await reemplazar(p, { antesDelCierre: false });
    expect((await p.correr()).razon).toBe('unificado');
    const u = p.doc().unificacion;
    expect(u.apertura.storage_path).toBe(p.a.ruta);
    expect(u.apertura_vigente_url).toBe(nueva.url);
    expect(u.aperturas_descartadas).toEqual([
      { storage_path: nueva.ruta, refirmada: false, posterior_al_cierre: true },
    ]);
    expect(await paginasUnidas(p)).toBe(4); // 3 de la original + 1 de cierre
    expect((await p.correr()).razon).toBe('ya_unificado');
    expect(p.db.escrituras).toHaveLength(1);
  });

  it('refirmada después de ya unificado: misma clave, pero queda registrada', async () => {
    const p = await permiso();
    await p.correr();
    const primera = p.doc();
    const nueva = await reemplazar(p, { antesDelCierre: false });
    expect((await p.correr()).razon).toBe('unificado');
    const d = p.doc();
    expect(d.unificacion.clave).toBe(primera.unificacion.clave);
    expect(d.pdf_unificado_url).toBe(primera.pdf_unificado_url);
    expect(d.pdf_unificado_sha256).toBe(primera.pdf_unificado_sha256);
    expect(d.unificacion.apertura_vigente_url).toBe(nueva.url);
    expect(d.unificacion.aperturas_descartadas).toHaveLength(1);
    expect((await p.correr()).razon).toBe('ya_unificado');
  });

  it('corrección ANTES del cierre: usa la corregida', async () => {
    const p = await permiso();
    const nueva = await reemplazar(p, { antesDelCierre: true });
    expect((await p.correr()).razon).toBe('unificado');
    expect(p.doc().unificacion.apertura.storage_path).toBe(nueva.ruta);
    expect(p.doc().unificacion.aperturas_descartadas).toEqual([]);
    expect(await paginasUnidas(p)).toBe(6);
  });

  it('una versión marcada refirmada no se usa aunque sea anterior al cierre', async () => {
    const p = await permiso();
    const nueva = await reemplazar(p, { antesDelCierre: true, marcas: { refirmada: true } });
    expect((await p.correr()).razon).toBe('unificado');
    expect(p.doc().unificacion.apertura.storage_path).toBe(nueva.ruta);
    expect(p.doc().unificacion.aperturas_descartadas).toEqual([
      { storage_path: p.a.ruta, refirmada: true, posterior_al_cierre: false },
    ]);
  });

  it('un envío atrasado de la cola no desplaza a la vigente aunque subiera después', async () => {
    const p = await permiso();
    const tarde = p.almacen.subir(ruta('apertura_0'), await apertura('atrasada'), 'tk', p.creado(p.c) - 1);
    p.db.cambiar(ID, {
      versiones_apertura: [{ pdf_url: tarde.url, pdf_storage_path: tarde.ruta, motivo: 'envio_atrasado' }],
    });
    await p.correr();
    expect(p.doc().unificacion.apertura.storage_path).toBe(p.a.ruta);
  });

  it.each(['fecha_cierre_servidor', 'fecha_cierre_dispositivo'])(
    'una %s posterior al PDF de cierre no admite lo subido después de él',
    async (campo) => {
      const p = await permiso();
      const nueva = await reemplazar(p, { antesDelCierre: false });
      p.db.cambiar(ID, { [campo]: p.creado(nueva) + 1000 });
      await p.correr();
      expect(p.doc().unificacion.apertura.storage_path).toBe(p.a.ruta);
    },
  );

  it('fecha_cierre_servidor anterior al PDF de cierre manda', async () => {
    const p = await permiso();
    const nueva = await reemplazar(p, { antesDelCierre: true });
    p.db.cambiar(ID, { fecha_cierre_servidor: p.creado(nueva) - 1 });
    await p.correr();
    expect(p.doc().unificacion.apertura.storage_path).toBe(p.a.ruta);
  });

  it('ninguna apertura anterior al cierre: revisar sin unir', async () => {
    const p = await permiso();
    p.db.cambiar(ID, { fecha_cierre_servidor: p.creado(p.a) - 1 });
    expect(await p.correr()).toEqual({ enlazado: true, razon: 'sin_apertura_original' });
    const d = p.doc();
    expect(d.unificacion).toMatchObject({ estado: 'revisar', motivo: 'sin_apertura_original', apertura: null });
    expect(d.unificacion.aperturas_descartadas).toEqual([
      { storage_path: p.a.ruta, refirmada: false, posterior_al_cierre: true },
    ]);
    expect(d.pdf_unificado_url).toBeUndefined();
    expect((await p.correr()).razon).toBe('ya_marcado');
    expect(p.db.escrituras).toHaveLength(1);
  });

  it('versión con ruta de otro formulario: no se lee ese objeto', async () => {
    const p = await permiso();
    const ajena = p.almacen.subir(ruta('x', 'otro'), await apertura('ajena'));
    p.db.cambiar(ID, { versiones_apertura: [{ pdf_url: ajena.url, pdf_storage_path: ajena.ruta }] });
    expect((await p.correr()).razon).toBe('unificado');
    expect(p.almacen.lecturas).not.toContain(ajena.ruta);
  });

  it('permiso abierto con la app anterior: sin ruta guardada se toma la de la URL', async () => {
    const p = await permiso({ pdf_apertura_storage_path: null });
    expect((await p.correr()).razon).toBe('unificado');
    expect(p.doc().unificacion.apertura.storage_path).toBe(p.a.ruta);
  });
});
