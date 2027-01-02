// @vitest-environment node
/**
 * El bucket como lo ve una cuenta que solo puede leer y crear: sin
 * `objects.delete`, recrear puede dar 403 (no 412) y, sin `objects.list`, un
 * objeto inexistente puede dar 403 (no 404).
 */
const { almacenDeBucket } = require('../lib/almacen');
const { procesar } = require('../lib/procesar');
const { urlDeDescarga } = require('../lib/rutas');
const { dbFalsa, BUCKET, BORRAR } = require('./dobles');
const { apertura, soloCierre } = require('./sinteticos');

const error = (code) => Object.assign(new Error(`HTTP ${code}`), { code });

function bucketFalso({ alGuardarExistente = 403, ausente = 404 } = {}) {
  const objetos = new Map();
  const guardados = [];
  let generacion = 0;
  const poner = (nombre, bytes, metadata = {}) => {
    generacion += 1;
    objetos.set(nombre, { bytes, generation: generacion, metadata, creado: generacion * 1000 });
  };
  const leer = (nombre) => {
    if (!objetos.has(nombre)) throw error(ausente);
    return objetos.get(nombre);
  };
  return {
    objetos,
    guardados,
    poner,
    file: (nombre) => ({
      getMetadata: async () => {
        const o = leer(nombre);
        return [{
          generation: o.generation, size: o.bytes.length,
          timeCreated: new Date(o.creado).toISOString(), metadata: o.metadata,
        }];
      },
      download: async () => [leer(nombre).bytes],
      save: async (bytes, opciones) => {
        guardados.push(nombre);
        if (objetos.has(nombre)) throw error(alGuardarExistente);
        poner(nombre, bytes, opciones.metadata.metadata);
      },
    }),
  };
}

describe('B4: crear sin permiso de borrar', () => {
  it.each([403, 412])('un objeto que ya existe no se vuelve a subir (recrear daría %s)', async (code) => {
    const bucket = bucketFalso({ alGuardarExistente: code });
    bucket.poner('x.pdf', Buffer.from('a'));
    expect(await almacenDeBucket(bucket).crear('x.pdf', Buffer.from('b'), {})).toEqual({ creado: false });
    expect(bucket.guardados).toEqual([]);
  });

  /** Otra ejecución crea el objeto entre la consulta y la subida. */
  const carrera = (code) => {
    const bucket = bucketFalso();
    const archivo = bucket.file;
    bucket.file = (nombre) => ({
      ...archivo(nombre),
      save: async () => {
        bucket.poner(nombre, Buffer.from('de otro'));
        throw error(code);
      },
    });
    return bucket;
  };

  it.each([403, 412])('carrera: un %s con el objeto ya creado es "existe"', async (code) => {
    expect(await almacenDeBucket(carrera(code)).crear('x.pdf', Buffer.from('b'), {})).toEqual({ creado: false });
  });

  it('un 403 sin objeto es falta de permiso: se lanza para reintentar', async () => {
    const bucket = bucketFalso();
    bucket.file = () => ({
      getMetadata: async () => { throw error(404); },
      save: async () => { throw error(403); },
    });
    await expect(almacenDeBucket(bucket).crear('x.pdf', Buffer.from('b'), {})).rejects.toMatchObject({ code: 403 });
  });
});

describe('B5: 403 en vez de 404 (IAM por prefijo)', () => {
  const ID = 'form1';
  const ruta = (n) => `pdfs/o/u/${ID}/${n}.pdf`;

  async function permisoSinCierreEnStorage() {
    const bucket = bucketFalso({ ausente: 403 });
    bucket.poner(ruta('a'), await apertura());
    const url = (n) => urlDeDescarga(BUCKET, ruta(n), 'tk');
    const db = dbFalsa({
      [ID]: {
        tipo: 'permiso_alturas',
        pdf_url: url('a'),
        pdf_apertura_url: url('a'),
        pdf_apertura_storage_path: ruta('a'),
        pdf_cierre_url: url('c'),
        pdf_cierre_storage_path: ruta('c'),
      },
    });
    const correr = (opciones) => procesar({
      id: ID, db, bucket: BUCKET, fecha: () => 1, borrar: BORRAR, almacen: almacenDeBucket(bucket, opciones),
    });
    return { bucket, db, correr, poner: async () => bucket.poner(ruta('c'), await soloCierre()) };
  }

  it('en la función se marca sin reintentar, y se arregla solo cuando aparece', async () => {
    const p = await permisoSinCierreEnStorage();
    const avisos = [];
    const opciones = { prohibidoEsAusente: (r) => avisos.push(r) };
    expect((await p.correr(opciones)).razon).toBe('origen_no_encontrado');
    expect(avisos).toContain(ruta('c'));
    await p.poner();
    expect((await p.correr(opciones)).razon).toBe('unificado');
  });

  it('en el script un 403 es un error de lectura, no una marca', async () => {
    const p = await permisoSinCierreEnStorage();
    await expect(p.correr()).rejects.toMatchObject({ code: 403 });
    expect(p.db.escrituras).toEqual([]);
  });
});
