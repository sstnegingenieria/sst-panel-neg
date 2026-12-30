// @vitest-environment node
/** Fallos de la revisión independiente: qué apertura se usa y cuándo se retira un unificado. */
const { procesar } = require('../lib/procesar');
const { almacenFalso, dbFalsa, BUCKET, BORRAR } = require('./dobles');
const { apertura, soloCierre, completo } = require('./sinteticos');

const ID = 'form1';
const ruta = (nombre) => `pdfs/obra1/user1/${ID}/${nombre}.pdf`;
const HORA = 3_600_000;
const T = 1_000_000 * HORA;

/** Apertura subida a `T` y cierre a `T + 8h`, salvo que se diga otra cosa. */
async function permiso({ creadoApertura = T, creadoCierre = T + 8 * HORA, extra = {} } = {}) {
  const almacen = almacenFalso();
  // Como la app: el nombre lleva la hora del teléfono al subirlo.
  const a = almacen.subir(ruta(`permiso_alturas_${creadoApertura}`), await apertura(), 'tk', creadoApertura);
  const c = almacen.subir(ruta('cierre_2'), await soloCierre(), 'tk', creadoCierre);
  const db = dbFalsa({
    [ID]: {
      tipo: 'permiso_alturas',
      pdf_url: a.url,
      pdf_apertura_url: a.url,
      pdf_apertura_storage_path: a.ruta,
      pdf_cierre_url: c.url,
      pdf_cierre_storage_path: c.ruta,
      ...extra,
    },
  });
  let reloj = 0;
  const correr = () => procesar({ id: ID, db, almacen, bucket: BUCKET, fecha: () => ++reloj, borrar: BORRAR });
  const subir = async (nombre, creado, paginas = 5) => almacen.subir(
    ruta(nombre), await apertura(nombre, '— EN DOCUMENTO APARTE', paginas), 'tk', creado,
  );
  const version = (o, motivo, mas = {}) => ({ pdf_url: o.url, pdf_storage_path: o.ruta, motivo, ...mas });
  const vigente = (o) => ({ pdf_url: o.url, pdf_apertura_url: o.url, pdf_apertura_storage_path: o.ruta });
  const doc = () => db.datos.get(ID);
  return { almacen, db, a, c, correr, subir, version, vigente, doc };
}

const usada = (p) => p.doc().unificacion.apertura.storage_path;

describe('B1: la apertura vigente y válida se usa siempre', () => {
  it('un envío repetido posterior a la vigente no la desplaza', async () => {
    const p = await permiso();
    const repetida = await p.subir('apertura_3', T + HORA);
    p.db.cambiar(ID, { versiones_apertura: [p.version(repetida, 'envio_repetido')] });
    await p.correr();
    expect(usada(p)).toBe(p.a.ruta);
  });

  it('si la vigente no vale, envío repetido y atrasado quedan de últimas', async () => {
    const p = await permiso();
    const refirmada = await p.subir('apertura_9', T + 20 * HORA);
    const repetida = await p.subir('apertura_3', T + 2 * HORA);
    const atrasada = await p.subir('apertura_4', T + 3 * HORA);
    p.db.cambiar(ID, {
      ...p.vigente(refirmada),
      versiones_apertura: [
        p.version(p.a, 'reemplazada_por_correccion'),
        p.version(repetida, 'envio_repetido'),
        p.version(atrasada, 'envio_atrasado'),
      ],
    });
    await p.correr();
    expect(usada(p)).toBe(p.a.ruta);
  });
});

describe('B2: cuándo una apertura es posterior al cierre', () => {
  it('cierre sin señal a las 10, corrección a las 11, subida del cierre a las 18: usa la original', async () => {
    const p = await permiso({ creadoApertura: T, creadoCierre: T + 18 * HORA });
    const corregida = await p.subir('apertura_5', T + 11 * HORA);
    p.db.cambiar(ID, {
      ...p.vigente(corregida),
      versiones_apertura: [p.version(p.a, 'reemplazada_por_correccion')],
      pdf_apertura_generada_en: T + 11 * HORA,
      fecha_cierre_dispositivo: T + 10 * HORA,
      fecha_cierre_servidor: T + 18 * HORA,
    });
    await p.correr();
    expect(usada(p)).toBe(p.a.ruta);
    expect(p.doc().unificacion.aperturas_descartadas).toEqual([
      { storage_path: corregida.ruta, refirmada: false, posterior_al_cierre: true },
    ]);
  });

  it('una fecha_cierre_servidor escrita a mano no estira el tope más allá del PDF de cierre', async () => {
    const p = await permiso();
    const tarde = await p.subir('apertura_5', T + 30 * HORA);
    p.db.cambiar(ID, {
      ...p.vigente(tarde),
      versiones_apertura: [p.version(p.a, 'reemplazada_por_correccion')],
      fecha_cierre_servidor: T + 1000 * HORA,
    });
    await p.correr();
    expect(usada(p)).toBe(p.a.ruta);
  });

  it('original restaurada con la marca de la refirmada en el documento: se usa la original', async () => {
    // Así quedaron permisos reparados: vuelve la URL original, pero
    // pdf_apertura_generada_en sigue siendo el de la refirmada.
    const p = await permiso();
    const original = await p.subir(`permiso_alturas_${T - HORA}`, T - HORA);
    const refirmada = await p.subir(`permiso_alturas_${T + 100 * HORA}`, T + 100 * HORA);
    p.db.cambiar(ID, {
      ...p.vigente(original),
      versiones_apertura: [p.version(refirmada, 'refirmada', { refirmada: true })],
      pdf_apertura_generada_en: T + 100 * HORA,
      fecha_cierre_dispositivo: T + 7 * HORA,
    });
    expect((await p.correr()).razon).toBe('unificado');
    expect(usada(p)).toBe(original.ruta);
  });

  it('con la marca propia del archivo, la corrección posterior al cierre sigue fuera', async () => {
    const p = await permiso({ creadoApertura: T, creadoCierre: T + 18 * HORA });
    const corregida = await p.subir(`permiso_alturas_${T + 11 * HORA + 5000}`, T + 11 * HORA);
    p.db.cambiar(ID, {
      ...p.vigente(corregida),
      versiones_apertura: [p.version(p.a, 'reemplazada_por_correccion')],
      pdf_apertura_generada_en: T + 11 * HORA,
      fecha_cierre_dispositivo: T + 10 * HORA,
    });
    await p.correr();
    expect(usada(p)).toBe(p.a.ruta);
  });

  it('la hora de teléfono del cierre no se compara con la creación en Storage', async () => {
    // Apertura y cierre salen juntos de la cola: se suben horas después de cerrar.
    const p = await permiso({
      creadoApertura: T + 8 * HORA,
      creadoCierre: T + 8 * HORA + 1000,
      extra: { fecha_cierre_dispositivo: T, pdf_apertura_generada_en: T - HORA },
    });
    expect((await p.correr()).razon).toBe('unificado');
    expect(usada(p)).toBe(p.a.ruta);
  });
});

describe('B3: nada posterior al cierre retira un unificado bueno', () => {
  async function unificado() {
    const p = await permiso();
    expect((await p.correr()).razon).toBe('unificado');
    return { ...p, antes: p.doc() };
  }

  const sigueIgual = (p) => {
    const d = p.doc();
    expect(d.unificacion.estado).toBe('ok');
    expect(d.pdf_unificado_url).toBe(p.antes.pdf_unificado_url);
    expect(d.pdf_unificado_sha256).toBe(p.antes.pdf_unificado_sha256);
    expect(d.unificacion.apertura).toEqual(p.antes.unificacion.apertura);
    expect(d.unificacion.cierre).toEqual(p.antes.unificacion.cierre);
  };

  const estable = async (p) => {
    const escrituras = p.db.escrituras.length;
    expect((await p.correr()).enlazado).toBe(false);
    expect(p.db.escrituras).toHaveLength(escrituras);
  };

  it('teléfono sin #7 que solo cambia pdf_url: se trata como descartado', async () => {
    const p = await unificado();
    const otro = p.almacen.subir(ruta('cierre_viejo'), await completo(), 'tk', T + 20 * HORA);
    p.db.cambiar(ID, { pdf_url: otro.url });
    await p.correr();
    sigueIgual(p);
    expect(p.doc().unificacion.aperturas_descartadas).toEqual([
      { storage_path: otro.ruta, refirmada: false, posterior_al_cierre: true },
    ]);
    await estable(p);
  });

  it('un pdf_url ajeno posterior al cierre tampoco impide la primera unión', async () => {
    const p = await permiso();
    const otro = p.almacen.subir(ruta('cierre_viejo'), await completo(), 'tk', T + 20 * HORA);
    p.db.cambiar(ID, { pdf_url: otro.url });
    expect((await p.correr()).razon).toBe('unificado');
  });

  it('un pdf_url ajeno anterior al cierre: conserva el unificado y avisa; al volver, se quita', async () => {
    const p = await unificado();
    const otro = p.almacen.subir(ruta('correccion_vieja'), await completo(), 'tk', T + HORA);
    p.db.cambiar(ID, { pdf_url: otro.url });
    await p.correr();
    sigueIgual(p);
    expect(p.doc().unificacion.aviso).toEqual({ motivo: 'pdf_url_ajeno', detalle: null });
    await estable(p);
    p.db.cambiar(ID, { pdf_url: p.a.url });
    await p.correr();
    sigueIgual(p);
    expect(p.doc().unificacion.aviso).toBeUndefined();
  });

  it.each(['a', 'c'])('original borrado de pdfs/ (%s): conserva y avisa', async (lado) => {
    const p = await unificado();
    p.almacen.objetos.delete(p[lado].ruta);
    p.db.cambiar(ID, { revision_sst: { estado: 'aprobado' } });
    await p.correr();
    sigueIgual(p);
    expect(p.doc().unificacion.aviso).toMatchObject({ motivo: 'origen_no_encontrado' });
    await estable(p);
  });

  it.each([
    ['apertura', 'a', async () => apertura('pisada')],
    ['cierre', 'c', async () => soloCierre('pisado')],
    ['cierre, con un archivo cortado', 'c', async () => Buffer.from('%PDF-1.7 cortado')],
  ])('original sobrescrito en la misma ruta (%s): conserva y avisa', async (_n, lado, bytes) => {
    const p = await unificado();
    p.almacen.subir(p[lado].ruta, await bytes(), 'tk', T + 30 * HORA);
    await p.correr();
    sigueIgual(p);
    expect(p.doc().unificacion.aviso).toMatchObject({ motivo: 'origen_sobrescrito' });
    await estable(p);
  });

  it('una refirmación marcada de la apertura usada sí obliga a rehacerlo', async () => {
    const p = await unificado();
    const otra = await p.subir('apertura_0', T - HORA);
    p.db.cambiar(ID, {
      ...p.vigente(otra),
      versiones_apertura: [p.version(p.a, 'reparacion', { refirmada: true })],
    });
    await p.correr();
    expect(usada(p)).toBe(otra.ruta);
  });
});

/** Sube una apertura con el nombre que le pone la app. */
const conHora = (p, hora, paginas) => p.subir(`permiso_alturas_${hora}`, hora, paginas);

describe('N1: correcciones generadas después del cierre', () => {
  /** Cierre sin señal a las 10; correcciones a las 11 y 12; el cierre sube a las 18. */
  async function dosCorrecciones({ conOriginal }) {
    const p = await permiso({ creadoCierre: T + 18 * HORA });
    const a = await conHora(p, T + 11 * HORA);
    const b = await conHora(p, T + 12 * HORA);
    const previas = conOriginal ? [p.version(p.a, 'reemplazada_por_correccion')] : [];
    p.db.cambiar(ID, {
      ...p.vigente(b),
      versiones_apertura: [...previas, p.version(a, 'reemplazada_por_correccion')],
      pdf_apertura_generada_en: T + 12 * HORA,
      fecha_cierre_dispositivo: T + 10 * HORA,
      fecha_cierre_servidor: T + 18 * HORA,
    });
    return { ...p, correccion: a };
  }

  it('usa la original, no la corrección de las 11', async () => {
    const p = await dosCorrecciones({ conOriginal: true });
    await p.correr();
    expect(usada(p)).toBe(p.a.ruta);
    expect(p.doc().unificacion.aperturas_descartadas).toHaveLength(2);
  });

  it('sin ninguna anterior al cierre: revisar', async () => {
    const p = await dosCorrecciones({ conOriginal: false });
    expect((await p.correr()).razon).toBe('sin_apertura_original');
  });
});

describe('N3: un ok conserva la apertura ya usada', () => {
  /** Unificado con la original porque la vigente se generó después del cierre. */
  async function conOriginalUsada() {
    const p = await permiso({ creadoCierre: T + 18 * HORA });
    const corregida = await conHora(p, T + 11 * HORA);
    p.db.cambiar(ID, {
      ...p.vigente(corregida),
      versiones_apertura: [p.version(p.a, 'reemplazada_por_correccion')],
      pdf_apertura_generada_en: T + 11 * HORA,
      fecha_cierre_dispositivo: T + 10 * HORA,
    });
    expect((await p.correr()).razon).toBe('unificado');
    expect(usada(p)).toBe(p.a.ruta);
    return { ...p, antes: p.doc() };
  }

  const noSeRehace = async (p) => {
    const escrituras = p.db.escrituras.length;
    await p.correr();
    expect(usada(p)).toBe(p.a.ruta);
    expect(p.doc().pdf_unificado_url).toBe(p.antes.pdf_unificado_url);
    expect(p.doc().unificacion.estado).toBe('ok');
    expect(p.db.escrituras).toHaveLength(escrituras);
  };

  it.each([
    ['bajar pdf_apertura_generada_en', { pdf_apertura_generada_en: T }],
    ['subir fecha_cierre_dispositivo', { fecha_cierre_dispositivo: T + 15 * HORA }],
    ['poner fecha_cierre_servidor antes de todo', { fecha_cierre_servidor: T - HORA }],
  ])('%s no lo rehace', async (_n, cambios) => {
    const p = await conOriginalUsada();
    p.db.cambiar(ID, cambios);
    await noSeRehace(p);
  });

  it('quitar de versiones la apertura usada no la cambia', async () => {
    const p = await conOriginalUsada();
    p.db.cambiar(ID, { versiones_apertura: [] });
    await p.correr();
    expect(usada(p)).toBe(p.a.ruta);
    expect(p.doc().pdf_unificado_url).toBe(p.antes.pdf_unificado_url);
  });

  it.each([
    ['con marca de cerrado', { fecha_cierre_servidor: T + 18 * HORA }],
    ['sin ninguna marca', {}],
  ])('si el documento ya no trae el cierre (%s), conserva y avisa', async (_n, marcas) => {
    const p = await conOriginalUsada();
    p.db.cambiar(ID, { pdf_cierre_url: null, pdf_cierre_storage_path: null, ...marcas });
    await p.correr();
    expect(p.doc().unificacion.estado).toBe('ok');
    expect(p.doc().pdf_unificado_url).toBe(p.antes.pdf_unificado_url);
    expect(p.doc().unificacion.aviso).toEqual({ motivo: 'falta_cierre', detalle: null });
    expect((await p.correr()).enlazado).toBe(false);
  });
});

describe('N4: una versión inservible no bloquea a la vigente', () => {
  const rota = (ruta_) => ({ pdf_url: `https://x.invalid/${ruta_}`, pdf_storage_path: ruta_ });

  it.each([
    ['con ruta de otro formulario', 'pdfs/obra1/user1/otro/permiso_alturas_1.pdf'],
    ['cuyo objeto no existe', ruta('permiso_alturas_borrada')],
  ])('%s', async (_n, mala) => {
    const p = await permiso();
    p.db.cambiar(ID, { versiones_apertura: [rota(mala)] });
    expect((await p.correr()).razon).toBe('unificado');
    expect(usada(p)).toBe(p.a.ruta);
  });

  it('si la vigente no sirve, la versión inservible sí se revisa', async () => {
    const p = await permiso();
    const tarde = await conHora(p, T + 20 * HORA);
    p.db.cambiar(ID, {
      ...p.vigente(tarde),
      versiones_apertura: [rota('pdfs/obra1/user1/otro/permiso_alturas_1.pdf')],
    });
    expect((await p.correr()).razon).toBe('ruta_invalida');
  });
});

describe('F1: un aviso no da por juzgada a la vigente nueva', () => {
  /** Unificado con la original; llega una corrección subida antes del cierre. */
  async function llegaCorreccion() {
    const p = await permiso();
    await p.correr();
    const antes = p.doc();
    const nueva = await conHora(p, T + HORA);
    p.db.cambiar(ID, { ...p.vigente(nueva), versiones_apertura: [p.version(p.a, 'reemplazada_por_correccion')] });
    return { p, nueva, antes };
  }

  /** Cada causa impide usar la nueva y devuelve cómo se resuelve. */
  const causas = {
    origen_no_encontrado: ({ p, nueva }) => {
      const { metadata } = p.almacen;
      p.almacen.metadata = async (r) => (r === nueva.ruta ? null : metadata.call(p.almacen, r));
      return () => { p.almacen.metadata = metadata; };
    },
    pdf_ilegible: async ({ p, nueva }) => {
      p.almacen.subir(nueva.ruta, Buffer.from('%PDF-1.7 cortado'), 'tk', T + HORA);
      const bytes = await apertura('completa', '— EN DOCUMENTO APARTE', 5);
      return () => { p.almacen.subir(nueva.ruta, bytes, 'tk', T + HORA); };
    },
    pdf_url_ajeno: async ({ p, nueva }) => {
      const otro = p.almacen.subir(ruta('otra_cosa'), await completo(), 'tk', T + 2 * HORA);
      p.db.cambiar(ID, { pdf_url: otro.url });
      return () => { p.db.cambiar(ID, { pdf_url: nueva.url }); };
    },
  };

  it.each(Object.keys(causas))('%s: el aviso sigue mientras siga la causa', async (motivo) => {
    const caso = await llegaCorreccion();
    const { p, nueva, antes } = caso;
    const resolver = await causas[motivo](caso);

    for (const vuelta of [1, 2]) {
      await p.correr();
      expect(p.doc().unificacion.aviso, `vuelta ${vuelta}`).toMatchObject({ motivo });
      expect(usada(p)).toBe(p.a.ruta);
      expect(p.doc().pdf_unificado_url).toBe(antes.pdf_unificado_url);
    }

    resolver();
    await p.correr();
    expect(usada(p)).toBe(nueva.ruta);
    expect(p.doc().unificacion.aviso).toBeUndefined();
    expect((await p.correr()).enlazado).toBe(false);
  });
});
