/**
 * LA GUARDA DE RUTAS DE LA OBLIGACIÓN DE CIERRE.
 *
 * Calco deliberado de `radarRutas.test.ts`, por la misma razón: la función
 * corre con una cuenta de servicio cuyo rol es `roles/datastore.user`, que es
 * **todo-o-nada sobre la base de datos** (IAM no llega a nivel de colección y
 * los clientes de servidor OMITEN las Security Rules). Lo único que impide que
 * la obligación escriba en `users` o en `proyectos` es nuestro código.
 *
 * Este archivo convierte esa intención en un control:
 *
 *  1. la matriz de rutas permitidas y negadas;
 *  2. que la lista blanca tenga EXACTAMENTE tres entradas (ampliarla es un
 *     diff visible, no un descuido);
 *  3. que el CÓDIGO FUENTE de la función no construya referencias por fuera de
 *     sus puertas, y que cada ESCRITURA pase por el validador;
 *  4. que el guardarraíl del RADAR no se haya tocado (su lista sigue en dos).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  COL_LICITACIONES_OBL, COL_USERS_OBL, COL_AVISOS_LICITACION, COL_NOTIFICACIONES,
  RUTA_ESTADO_OBLIGACION, RUTAS_ESCRITURA_OBLIGACION, RUTAS_LECTURA_OBLIGACION,
  COLECCIONES_CONSULTA_OBLIGACION, CUENTA_SERVICIO_OBLIGACION,
  rutaAvisoLicitacion, rutaNotificacion,
  esRutaDeEscrituraObligacion, validarRutaEscrituraObligacion,
} from '../obligacionRutas'
import { RUTAS_ESCRITURA_RADAR } from '../radarRutas'
import {
  CAMPOS_USUARIO_LEIDOS, proyectarUsuario, resolverDestinatarios,
} from '../obligacionCierre'

const RAIZ = resolve(__dirname, '../../../..')
const RUTA_CF = resolve(RAIZ, 'functions-radar/src/obligacion.ts')
const RUTA_INDEX = resolve(RAIZ, 'functions-radar/src/index.ts')
const RUTA_PURA = resolve(RAIZ, 'src/utils/sigp/obligacionCierre.ts')
const fuenteCF = readFileSync(RUTA_CF, 'utf8')
const fuenteIndex = readFileSync(RUTA_INDEX, 'utf8')
const fuentePura = readFileSync(RUTA_PURA, 'utf8')

/** El salto de línea, en un solo sitio (un literal suelto es frágil de editar). */
const NL = String.fromCharCode(10)

/** Las líneas de código, sin las de comentario. */
const lineasDeCodigo = (fuente: string): string[] =>
  fuente.split(NL).filter((l) => {
    const t = l.trim()
    return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
  })

/** El código sin comentarios, como un solo texto. */
const soloCodigo = (fuente: string): string => lineasDeCodigo(fuente).join(NL)

const codigoCF = soloCodigo(fuenteCF)
const codigoIndex = soloCodigo(fuenteIndex)
const codigoPura = soloCodigo(fuentePura)

// ── 1. La matriz ─────────────────────────────────────────────────────────────

describe('rutas que la obligación PUEDE escribir', () => {
  it('la proyección de un aviso', () => {
    expect(esRutaDeEscrituraObligacion('avisos_licitacion/secop_X_0f0f0f0f')).toBe(true)
    expect(esRutaDeEscrituraObligacion(rutaAvisoLicitacion('lic_1'))).toBe(true)
  })

  it('un aviso en `notificaciones`', () => {
    expect(esRutaDeEscrituraObligacion(
      rutaNotificacion('lic_1__T1__2026-12-09__uid-giovanny'))).toBe(true)
  })

  it('su propio documento de estado', () => {
    expect(esRutaDeEscrituraObligacion(RUTA_ESTADO_OBLIGACION)).toBe(true)
    expect(RUTA_ESTADO_OBLIGACION).toBe('configuracion/obligacion_cierre')
  })
})

describe('rutas que la obligación NO puede escribir', () => {
  it('CLAVE: `users` se LEE para resolver roles, JAMÁS se escribe', () => {
    expect(RUTAS_LECTURA_OBLIGACION).toContain('users/{uid}')
    expect(esRutaDeEscrituraObligacion('users/uid-giovanny')).toBe(false)
  })

  it('CLAVE: `licitaciones` se LEE, no se escribe — escribir ahí fingiría un movimiento', () => {
    // Escribir el documento de la licitación movería `fecha_actualizacion` y
    // `actualizado_por` en cada corrida: el proceso parecería «movido» todos
    // los días sin que nadie lo moviera, justo en el campo que dice si alguien
    // lo atendió.
    expect(RUTAS_LECTURA_OBLIGACION).toContain('licitaciones/{docId}')
    expect(esRutaDeEscrituraObligacion('licitaciones/secop_X_0f0f0f0f')).toBe(false)
  })

  it('las colecciones de los otros frentes', () => {
    for (const r of [
      'proyectos/pry_1',
      'cotizaciones/cot_1',
      'contratistas/c_1',
      'formularios/f_1',
      'obras/pry_1',
      'verificaciones_sst/pry_1',
      'compras_proyecto/pry_1',
      'registros_horario/ev_1',
      'consecutivos/LIC_2026',
      'contadores/LIC_2026',
    ]) {
      expect(esRutaDeEscrituraObligacion(r), r).toBe(false)
    }
  })

  it('otros documentos de `configuracion`, que tienen otros dueños', () => {
    for (const r of [
      'configuracion/radar_secop',          // el del RADAR, no el suyo
      'configuracion/vocabulario_neg',
      'configuracion/indicadores',
      'configuracion/horario',
      'configuracion/semaforo_versiones',
      'configuracion/censo_consecutivos',
    ]) {
      expect(esRutaDeEscrituraObligacion(r), r).toBe(false)
    }
  })

  it('las subcolecciones quedan fuera', () => {
    expect(esRutaDeEscrituraObligacion('avisos_licitacion/lic_1/historial/h_1')).toBe(false)
    expect(esRutaDeEscrituraObligacion('notificaciones/n_1/privado/x')).toBe(false)
  })

  it('la colección suelta, las rutas raras y la basura', () => {
    for (const r of [
      'avisos_licitacion',
      'notificaciones',
      '',
      '/notificaciones/x',
      'notificaciones//x',
      'notificaciones/',
      'notificaciones/..',
      'avisos_licitacion/../users/x',
      '  notificaciones/x',
      'notificaciones/x y',
      'NOTIFICACIONES/x',
    ]) {
      expect(esRutaDeEscrituraObligacion(r), JSON.stringify(r)).toBe(false)
    }
  })

  it('el validador LANZA, y el mensaje dice qué ruta y qué hacer', () => {
    expect(() => validarRutaEscrituraObligacion('users/uid-1')).toThrow(/RUTA NO PERMITIDA/)
    expect(() => validarRutaEscrituraObligacion('users/uid-1')).toThrow(/users\/uid-1/)
    expect(() => validarRutaEscrituraObligacion('users/uid-1'))
      .toThrow(/RUTAS_ESCRITURA_OBLIGACION/)
    expect(validarRutaEscrituraObligacion(rutaNotificacion('x'))).toBe('notificaciones/x')
  })
})

// ── 2. Las listas no crecen sin que se vea ──────────────────────────────────

describe('las listas declaradas', () => {
  it('la lista blanca de escritura tiene EXACTAMENTE tres entradas', () => {
    // Si este test cae, alguien amplió el alcance de escritura de la
    // obligación. Puede estar bien — pero es una decisión, y tiene que verse.
    expect(RUTAS_ESCRITURA_OBLIGACION).toEqual([
      'avisos_licitacion/{licitacionId}',
      'notificaciones/{avisoId}',
      'configuracion/obligacion_cierre',
    ])
  })

  it('las colecciones que consulta son dos, y las dos son de lectura', () => {
    expect(COLECCIONES_CONSULTA_OBLIGACION).toEqual(['licitaciones', 'users'])
    for (const c of COLECCIONES_CONSULTA_OBLIGACION) {
      expect(esRutaDeEscrituraObligacion(`${c}/algo`), c).toBe(false)
    }
  })

  it('los nombres de colección son los reales', () => {
    expect(COL_LICITACIONES_OBL).toBe('licitaciones')
    expect(COL_USERS_OBL).toBe('users')
    expect(COL_AVISOS_LICITACION).toBe('avisos_licitacion')
    expect(COL_NOTIFICACIONES).toBe('notificaciones')
  })

  it('CLAVE: las dos listas blancas siguen separadas', () => {
    // La obligación trae su propia lista en vez de ampliar la del radar: así
    // el radar no puede escribir avisos ni la obligación licitaciones.
    expect(RUTAS_ESCRITURA_RADAR).toEqual([
      'licitaciones/{docId}',
      'configuracion/radar_secop',
      // El radar avisa UNA cosa, con prefijo propio: no puede pisar los de acá.
      'notificaciones/fuente__{…}',
    ])
    // Y las dos listas son disjuntas.
    for (const r of RUTAS_ESCRITURA_OBLIGACION) {
      expect(RUTAS_ESCRITURA_RADAR, r).not.toContain(r)
    }
  })

  it('la cuenta de servicio es PROPIA, no la del radar', () => {
    expect(CUENTA_SERVICIO_OBLIGACION)
      .toBe('avisos-licitacion@neg-sst-app.iam.gserviceaccount.com')
    expect(CUENTA_SERVICIO_OBLIGACION).not.toContain('radar-secop')
  })
})

// ── 3. El código fuente de la Cloud Function ────────────────────────────────

describe('la función no construye referencias por fuera de sus puertas', () => {
  it('existe el archivo que se está vigilando', () => {
    // Una guarda que vigila un archivo que ya no existe es una guarda apagada.
    expect(fuenteCF.length).toBeGreaterThan(1000)
    expect(fuenteCF).toContain('avisarCierreLicitaciones')
  })

  it('CLAVE: `db.doc(` aparece SOLO en las dos puertas', () => {
    const lineas = lineasDeCodigo(fuenteCF).filter((l) => /db\.doc\(/.test(l))
    expect(lineas).toHaveLength(2)
    expect(lineas[0]).toContain('const refLectura')
    expect(lineas[1]).toContain('const refEscritura')
    expect(lineas[1]).toContain('validarRutaEscrituraObligacion(ruta)')
  })

  it('`db.collection(` aparece SOLO en la tercera puerta', () => {
    const lineas = lineasDeCodigo(fuenteCF).filter((l) => /db\.collection\(/.test(l))
    expect(lineas).toHaveLength(1)
    expect(lineas[0]).toContain('const consultaLectura')
  })

  it('los nombres de colección de las consultas salen de `obligacionRutas`', () => {
    expect(fuenteCF).toContain('COL_LICITACIONES_OBL')
    expect(fuenteCF).toContain('COL_USERS_OBL')
    // Y no escritos a mano.
    expect(fuenteCF).not.toMatch(/\.collection\(\s*['"]/)
    for (const lit of ["'licitaciones'", "'users'", "'notificaciones'", "'avisos_licitacion'"]) {
      expect(codigoCF, lit).not.toContain(lit)
    }
  })

  it('las puertas de consulta son de LECTURA: no se escribe por ahí', () => {
    const sospechosas = lineasDeCodigo(fuenteCF).filter(
      (l) => /consultaLectura\(/.test(l) && /\.(set|create|update|delete)\(/.test(l))
    expect(sospechosas).toEqual([])
  })

  it('CLAVE: toda ESCRITURA pasa por `refEscritura`', () => {
    // Por SENTENCIA y no por línea: una llamada a `lote.set(...)` puede ocupar
    // varias líneas, y un guard por línea la dejaría pasar sin verla. Para cada
    // verbo de escritura se exige `refEscritura(` dentro de la misma sentencia.
    const verbos = /(?:lote|ref)\.(?:set|create|update|delete)\(/g
    const hallazgos = [...codigoCF.matchAll(verbos)]
    const sospechosas = hallazgos
      .map((m) => codigoCF.slice(m.index ?? 0, (m.index ?? 0) + 200))
      .filter((sentencia) => !sentencia.includes('refEscritura('))
      .map((s) => s.split(NL).slice(0, 2).join(' ').trim())
    expect(sospechosas, 'escrituras sin refEscritura: ' + sospechosas.join(' | ')).toEqual([])
    // Y la guarda no es vacua: hay escrituras que revisar.
    expect(hallazgos.length).toBeGreaterThan(0)
  })

  it('nada de rutas armadas a mano', () => {
    const plantillas = fuenteCF.match(/`\$\{[^`]*\}\/\$\{[^`]*\}`/g) ?? []
    expect(plantillas).toEqual([])
  })

  it('las únicas rutas literales son las declaradas', () => {
    const permitidas = new Set<string>([
      ...RUTAS_ESCRITURA_OBLIGACION, ...RUTAS_LECTURA_OBLIGACION,
    ])
    const literales = (codigoCF.match(/'[a-z_]+\/[A-Za-z_0-9.-]+'/g) ?? [])
      .map((x) => x.slice(1, -1))
      .filter((x) => !permitidas.has(x))
    expect(literales, 'rutas literales no declaradas: ' + literales.join(', ')).toEqual([])
  })

  it('importa el guardarraíl y la capa pura, no copias de sus constantes', () => {
    expect(fuenteCF).toContain("from '../../src/utils/sigp/obligacionRutas'")
    expect(fuenteCF).toContain("from '../../src/utils/sigp/obligacionCierre'")
    expect(fuenteCF).toContain('validarRutaEscrituraObligacion')
    // Y no redefine el criterio por su cuenta.
    expect(/const\s+(ESTADOS_VIGILADOS|UMBRAL_T3|UMBRAL_T1|ROLES_POR_NIVEL)\s*=/
      .test(fuenteCF)).toBe(false)
  })

  it('CLAVE: tiene SU PROPIO schedule y SU PROPIA cuenta de servicio', () => {
    // El cambio que pidió Giovanny sobre el diseño: la obligación corre aunque
    // el radar se haya detenido. Se mira el CÓDIGO y no los comentarios: el
    // encabezado nombra `ingerirRadarSecopManana` justamente para explicar por
    // qué la obligación NO se colgó de ahí.
    expect(fuenteCF).toContain('onSchedule')
    expect(fuenteCF).toMatch(/schedule:\s*'0 7 \* \* 1-5'/)
    expect(codigoCF).toContain('CUENTA_SERVICIO_OBLIGACION')
    expect(codigoCF).not.toContain('corridaDelRadar')
    expect(codigoCF).not.toContain('ingerirRadarSecop')
    expect(codigoCF).not.toContain('radar-secop@')
  })

  it('el codebase la exporta, para que firebase-tools la descubra', () => {
    expect(fuenteIndex).toContain("export { avisarCierreLicitaciones } from './obligacion'")
  })

  it('el radar NO importa nada de la obligación: son independientes', () => {
    const sinElExport = codigoIndex.replace(
      /export \{ avisarCierreLicitaciones \} from '\.\/obligacion'/, '')
    expect(sinElExport).not.toContain('obligacion')
  })
})


// ── 5. La superficie de lectura de `users` ───────────────────────────────────
//
// La cuenta de la obligación lee `users` para UNA sola cosa: saber quién tiene
// hoy cada rol destinatario. `datastore.user` le deja leer el documento
// COMPLETO —nombre, correo, celular, cédula, documentos, obras asignadas—, así
// que lo único que acota la lectura es `proyectarUsuario`.
//
// Un comentario que diga «solo uid, rol y estado» no es un control: el control
// es que estos tests FALLEN si alguien agrega un cuarto campo.

/** El cuerpo de `proyectarUsuario`, sin comentarios. */
const cuerpoProyectarUsuario = (() => {
  const i = codigoPura.indexOf('export function proyectarUsuario')
  expect(i).toBeGreaterThan(-1)
  const j = codigoPura.indexOf(NL + '}', i)
  return codigoPura.slice(i, j)
})()

describe('de `users` solo se leen tres campos, y el test lo FIJA', () => {
  it('la lista declarada es exactamente uid · rol · estado', () => {
    expect([...CAMPOS_USUARIO_LEIDOS]).toEqual(['uid', 'rol', 'estado'])
  })

  it('el objeto proyectado no tiene NI UNA clave más que las declaradas', () => {
    const proyectado = proyectarUsuario('u1', {
      rol: 'gerencia_general', estado: 'activo',
      nombre: 'Giovanny Montes', email: 'g@neg.com', celular: '3001234567',
      cedula: '1098765432', documentos: { eps: 'x' }, obras_asignadas: ['o1'],
    })
    expect(Object.keys(proyectado).sort()).toEqual([...CAMPOS_USUARIO_LEIDOS].sort())
  })

  it('CLAVE: el CÓDIGO de `proyectarUsuario` toca SOLO `raw.rol` y `raw.estado`', () => {
    const accesos = [...cuerpoProyectarUsuario.matchAll(/raw\.([a-zA-Z_$][\w$]*)/g)]
      .map((m) => m[1])
    // No vacuo: si el regex deja de encontrar nada, el test no prueba nada.
    expect(accesos.length).toBeGreaterThanOrEqual(2)
    expect([...new Set(accesos)].sort()).toEqual(['estado', 'rol'])
  })

  it('y no hay puerta de atrás: ni `raw[...]`, ni `...raw`, ni `Object.keys(raw)`', () => {
    expect(cuerpoProyectarUsuario).not.toMatch(/raw\s*\[/)
    expect(cuerpoProyectarUsuario).not.toContain('...raw')
    expect(cuerpoProyectarUsuario).not.toMatch(/Object\.(keys|assign|entries)\(\s*raw/)
  })

  it('la consulta de la función proyecta CADA documento: no hay otra lectura de `users`', () => {
    // Una sola consulta a `users` en toda la función (la línea del import no
    // cuenta: lo que importa es cuántas veces se CONSULTA).
    const consultas = lineasDeCodigo(fuenteCF)
      .filter((l) => /consultaLectura\([^)]*COL_USERS_OBL/.test(l))
    expect(consultas.length).toBe(1)
    expect(codigoCF).toMatch(/proyectarUsuario\(d\.id, d\.data\(\)/)
    // Y el resultado de esa consulta no se usa crudo en ningún otro lado.
    expect(codigoCF.match(/proyectarUsuario\(/g)).toHaveLength(1)
  })

  it('ningún campo personal de `users` aparece en el CÓDIGO de la función ni de la capa pura', () => {
    const prohibidos = [
      'celular', 'cedula', 'email', 'correo', 'telefono',
      'obras_asignadas', 'documentos', 'foto', 'user_nombre',
    ]
    for (const campo of prohibidos) {
      expect(codigoCF).not.toContain(campo)
      expect(codigoPura).not.toContain(campo)
    }
  })

  it('`estado` se LEE pero no se escribe: no viaja al aviso ni a la proyección', () => {
    // Los destinatarios son UIDs pelados; el estado se queda en la resolución.
    const dest = resolverDestinatarios(
      [{ uid: 'u1', rol: 'gerencia_general', estado: 'activo' },
       { uid: 'u2', rol: 'admin', estado: 'activo' }],
      ['gerencia_general', 'admin'],
    )
    expect(dest.uids).toEqual(['u1', 'u2'])
    expect(JSON.stringify(dest)).not.toContain('activo')
    expect(JSON.stringify(dest)).not.toContain('estado')
  })
})

// ── 6. La identidad con la que corre ────────────────────────────────────────

describe('la cuenta de servicio es PROPIA, declarada y sin respaldo silencioso', () => {
  it('la dirección es la acordada, y no la del radar', () => {
    expect(CUENTA_SERVICIO_OBLIGACION)
      .toBe('avisos-licitacion@neg-sst-app.iam.gserviceaccount.com')
    expect(CUENTA_SERVICIO_OBLIGACION).not.toContain('radar-secop@')
  })

  it('la función la declara POR LA CONSTANTE, no por un literal suelto', () => {
    expect(codigoCF).toMatch(/serviceAccount:\s*CUENTA_SERVICIO_OBLIGACION/)
    // Un literal pegado a mano se desincroniza del guardarraíl y de la doc.
    expect(codigoCF).not.toMatch(/serviceAccount:\s*['"]/)
  })

  it('CLAVE: no hay fallback a la cuenta por defecto — si no existe, el deploy FALLA', () => {
    // Un `?? undefined` o un `||` acá sería exactamente el fallback silencioso
    // que haría correr la función con la cuenta de cómputo por defecto, que
    // suele traer `roles/editor`. Que el deploy falle es la compuerta.
    expect(codigoCF).not.toMatch(/serviceAccount:[^,\n]*(\?\?|\|\|)/)
    expect(codigoCF).not.toContain('-compute@developer.gserviceaccount.com')
    expect(codigoCF).not.toMatch(/serviceAccount:\s*process\.env/)
  })

  it('el paso previo está documentado con su comando, y la doc existe', () => {
    const doc = readFileSync(resolve(RAIZ, 'docs/obligacion-cierre-despliegue.md'), 'utf8')
    expect(doc).toContain(CUENTA_SERVICIO_OBLIGACION)
    expect(doc).toContain('gcloud iam service-accounts create avisos-licitacion')
    expect(doc).toContain('roles/datastore.user')
    expect(fuenteCF).toContain('docs/obligacion-cierre-despliegue.md')
  })
})
