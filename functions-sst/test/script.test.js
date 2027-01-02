// @vitest-environment node
/** El script de permisos existentes, sin emuladores. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { correr, restaurar } = require('../scripts/unificar-existentes');
const { almacenFalso, dbFalsa, BUCKET, BORRAR } = require('./dobles');
const { apertura, soloCierre } = require('./sinteticos');

async function fuente(ids = ['form1', 'form2']) {
  const almacen = almacenFalso();
  const docs = {};
  for (const id of ids) {
    const ruta = (n) => `pdfs/o/u/${id}/${n}.pdf`;
    const a = almacen.subir(ruta('a'), await apertura(id));
    const c = almacen.subir(ruta('c'), await soloCierre(id));
    docs[id] = {
      tipo: 'permiso_alturas',
      pdf_url: a.url,
      pdf_apertura_url: a.url,
      pdf_apertura_storage_path: a.ruta,
      pdf_cierre_url: c.url,
      pdf_cierre_storage_path: c.ruta,
    };
  }
  const db = dbFalsa(docs);
  let reloj = 5000;
  return {
    db,
    almacen,
    bucket: BUCKET,
    borrar: BORRAR,
    fecha: () => ++reloj,
    listar: async () => [...db.datos].map(([id, datos]) => ({ id, datos: structuredClone(datos) })),
  };
}

const temporal = () => fs.mkdtempSync(path.join(os.tmpdir(), 'unif-'));

async function ejecutar(f, extra = {}) {
  const lineas = [];
  const r = await correr({
    fuente: f, ejecutar: false, ids: null, respaldos: temporal(), log: (s) => lineas.push(s), ...extra,
  });
  return { ...r, salida: lineas.join('\n') };
}

/** Hace fallar la lectura de los PDF de `id`. */
function romper(f, id) {
  const { metadata } = f.almacen;
  f.almacen.metadata = async (ruta) => {
    if (ruta.includes(`/${id}/`)) throw Object.assign(new Error('lectura fallida'), { code: 403 });
    return metadata.call(f.almacen, ruta);
  };
}

describe('B6: errores de lectura e ids que no están', () => {
  it.each([false, true])('un error de lectura cuenta como fallo (ejecutar: %s)', async (real) => {
    const f = await fuente();
    romper(f, 'form2');
    const r = await ejecutar(f, { ejecutar: real });
    expect(r.fallos).toBe(1);
    expect(r.salida).toMatch(/Fallos de lectura: 1/);
  });

  it('avisa de los ids pedidos que no existen', async () => {
    const r = await ejecutar(await fuente(), { ids: ['form1', 'noesta'] });
    expect(r.salida).toMatch(/No encontrados.*noesta/);
    expect(r.planes).toHaveLength(1);
    expect(r.fallos).toBe(1); // main sale con código 1
  });
});

describe('N5: un respaldo que no se puede leer no aborta la corrida', () => {
  it('cuenta ese permiso como fallo, no lo escribe y sigue con los demás', async () => {
    const f = await fuente();
    // Referencia vieja a un objeto que ya no existe: sin listar responde 403.
    f.db.cambiar('form1', { pdf_storage_path: 'pdfs/o/u/form1/borrado.pdf' });
    const { metadata } = f.almacen;
    f.almacen.metadata = async (ruta) => {
      if (ruta.endsWith('/borrado.pdf')) throw Object.assign(new Error('lectura fallida'), { code: 403 });
      return metadata.call(f.almacen, ruta);
    };
    const r = await ejecutar(f, { ejecutar: true });
    expect(r.fallos).toBe(1);
    expect(r.salida).toMatch(/form1 {2}FALLO: no se pudo respaldar/);
    expect(f.db.datos.get('form1').unificacion).toBeUndefined();
    expect(f.db.datos.get('form2').unificacion.estado).toBe('ok');
    expect(fs.readdirSync(r.carpeta).sort()).toEqual(['corrida.json', 'form2']);
    await restaurar(r.carpeta, { fuente: f, ejecutar: true, log: () => {} });
    expect(f.db.datos.get('form2').unificacion).toBeUndefined();
  });
});

describe('B7: restaurar solo lo que escribió esa corrida', () => {
  it('respeta un registro que cambió después y devuelve el resto', async () => {
    const f = await fuente();
    const { carpeta } = await ejecutar(f, { ejecutar: true });
    // La función volvió a evaluar form2 después de la corrida.
    const despues = { ...f.db.datos.get('form2').unificacion, fecha: 999999 };
    f.db.cambiar('form2', { unificacion: despues });

    for (const real of [false, true]) {
      const lineas = [];
      await restaurar(carpeta, { fuente: f, ejecutar: real, log: (s) => lineas.push(s) });
      expect(lineas.join('\n')).toMatch(/form2 {2}se deja/);
    }
    expect(f.db.datos.get('form2').unificacion).toEqual(despues);
    expect(f.db.datos.get('form2').pdf_unificado_url).toBeDefined();
    expect(f.db.datos.get('form1').unificacion).toBeUndefined();
    expect(f.db.datos.get('form1').pdf_unificado_url).toBeUndefined();
  });
});
