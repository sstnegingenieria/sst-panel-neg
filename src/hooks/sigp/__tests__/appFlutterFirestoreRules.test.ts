// @vitest-environment node
//
// REGRESIÓN DE LA APP FLUTTER (`neg_sst_app/`, en producción) contra
// `firestore.rules`.
//
// Cada caso reproduce UNA operación de Firestore que la app ejecuta hoy, con
// la MISMA forma de datos que escribe el código Dart (inventario hecho en
// solo-lectura sobre `neg_sst_app/lib/` el 07-dic-2026). La cita de cada caso
// apunta al archivo Dart que la origina. Si un cambio de reglas rompe a la app,
// rompe esta batería ANTES de llegar a producción.
//
// Rol principal: `tecnico` (el usuario real de la app). Al final, un bloque
// documenta el resultado ACTUAL de las pantallas `screens/sst/` de la app con
// rol `sst` — no se cambia nada de ellas aquí; queda fijado para que un
// cambio de resultado sea visible.
//
// Comparar contra otra versión de las reglas (p. ej. la vigente en prod):
//   $env:REGLAS_FIRESTORE = '<ruta a un firestore.rules>'
// Por defecto se usa el `firestore.rules` del repo.
//
// NO forma parte del `npm test` por defecto. Se corre con:
//   npx firebase emulators:exec --project demo-neg --only firestore \
//     "npx vitest run --config vitest.emulator.config.ts src/hooks/sigp/__tests__/appFlutterFirestoreRules.test.ts"

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest'
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  addDoc, arrayUnion, collection, doc, documentId, getDoc, getDocs, orderBy, query,
  runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, where,
} from 'firebase/firestore'

const TIMEOUT = 30_000
const RUTA_REGLAS = process.env.REGLAS_FIRESTORE
  ?? resolve(__dirname, '../../../../firestore.rules')

const TEC = 'tec1'
const OTRO_TEC = 'tec2'
const SST = 'sst1'
const OBRA = 'o1'
const FORM = 'f_tec1'
const FORM_RECHAZADO = 'f_tec1_rech'
const NOTIF = 'n_tec1'

let env: RulesTestEnvironment
const comoTec = () => env.authenticatedContext(TEC, { email: `${TEC}@test.dev` }).firestore()
const comoSst = () => env.authenticatedContext(SST, { email: `${SST}@test.dev` }).firestore()

/** FormularioModel.toFirestore() — models/formulario_model.dart */
const formularioApp = (userId = TEC) => ({
  tipo: 'ats',
  obra_id: OBRA,
  obra_nombre: 'Subestación Norte',
  user_id: userId,
  user_nombre: 'Técnico Uno',
  contratista_nombre: 'Contratista Uno',
  data: { responsable: 'Técnico Uno', campo: 'valor' },
  fotos: [],
  firma_url: null,
  selfie_url: null,
  ubicacion: null,
  fecha_firma: null,
  firmado: false,
  fecha_creacion: serverTimestamp(),
})

beforeAll(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':')
  env = await initializeTestEnvironment({
    projectId: 'demo-neg',
    firestore: { rules: readFileSync(RUTA_REGLAS, 'utf8'), host, port: Number(port) },
  })
}, TIMEOUT)

afterAll(async () => { await env.cleanup() })

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    await setDoc(doc(d, 'users', TEC), {
      nombre: 'Técnico Uno', email: `${TEC}@test.dev`, estado: 'activo', rol: 'tecnico',
      contratista_id: 'c1', contratista_nombre: 'Contratista Uno', obras_asignadas: [OBRA],
      documentos: {},
    })
    await setDoc(doc(d, 'users', OTRO_TEC), {
      nombre: 'Técnico Dos', estado: 'pendiente', rol: 'tecnico', obras_asignadas: [],
    })
    await setDoc(doc(d, 'users', SST), { nombre: 'Sofía', estado: 'activo', rol: 'sst' })
    await setDoc(doc(d, 'contratistas', 'c1'), { nombre: 'Contratista Uno', nit: '900', estado: 'activo' })
    await setDoc(doc(d, 'obras', OBRA), {
      nombre_sitio: 'Subestación Norte', codigo: 'PRY-2026-001', cliente: 'EPM',
      nombre_completo: 'Subestación Norte | PRY-2026-001 | EPM', estado: 'activa',
    })
    await setDoc(doc(d, 'formularios', FORM), { ...formularioApp(), fecha_creacion: Timestamp.now() })
    await setDoc(doc(d, 'formularios', FORM_RECHAZADO), {
      ...formularioApp(), fecha_creacion: Timestamp.now(),
      revision_sst: { estado: 'rechazado', observacion: 'falta firma', revisado_por: SST },
    })
    await setDoc(doc(d, 'formularios', 'f_tec2'), { ...formularioApp(OTRO_TEC), fecha_creacion: Timestamp.now() })
    await setDoc(doc(d, 'notificaciones', NOTIF), {
      user_id: TEC, formulario_id: FORM_RECHAZADO, tipo: 'rechazado',
      titulo: 'Formulario rechazado', mensaje: 'falta firma', leido: false, fecha: Timestamp.now(),
    })
  })
}, TIMEOUT)

describe('app Flutter · registro de un técnico nuevo', () => {
  it('lee contratistas SIN sesión (selector del registro) — providers/app_provider.dart getContratistasActivos', async () => {
    await assertSucceeds(getDocs(collection(env.unauthenticatedContext().firestore(), 'contratistas')))
  })

  it('crea su propio users/{uid} (UserModel.toFirestore) — core/services/auth_service.dart registrarUsuario', async () => {
    const nuevo = env.authenticatedContext('nuevo', { email: 'nuevo@test.dev' }).firestore()
    await assertSucceeds(setDoc(doc(nuevo, 'users', 'nuevo'), {
      nombre: 'Nuevo', email: 'nuevo@test.dev', estado: 'pendiente', rol: 'tecnico',
      contratista_id: 'c1', contratista_nombre: 'Contratista Uno', obras_asignadas: [],
      documentos: { cedula_url: null, seguridad_social_url: null, curso_alturas_url: null },
      fecha_registro: serverTimestamp(),
      cedula: '1234', telefono: '300', eps: 'EPS', arl: 'ARL', fondo_pension: 'FP',
    }))
  })

  it('actualiza SOLO su mapa `documentos` — providers/auth_provider.dart → actualizarDocumentos', async () => {
    await assertSucceeds(updateDoc(doc(comoTec(), 'users', TEC), {
      documentos: { cedula_url: 'https://x/c.pdf', seguridad_social_url: null, curso_alturas_url: null },
    }))
  })
})

describe('app Flutter · sesión y obras del técnico', () => {
  it('lee su propio users/{uid} — core/services/auth_service.dart fetchCurrentUser', async () => {
    await assertSucceeds(getDoc(doc(comoTec(), 'users', TEC)))
  })

  it('lista sus obras asignadas por documentId in [...] — providers/app_provider.dart getObrasParaUsuario', async () => {
    await assertSucceeds(getDocs(query(collection(comoTec(), 'obras'), where(documentId(), 'in', [OBRA]))))
  })

  it('lee una obra por id — providers/form_provider.dart getObraPorId', async () => {
    await assertSucceeds(getDoc(doc(comoTec(), 'obras', OBRA)))
  })
})

describe('app Flutter · ciclo de un formulario del técnico', () => {
  it('consecutivo atómico en contadores (crear y luego incrementar) — firestore_service.dart siguienteConsecutivo', async () => {
    const db = comoTec()
    for (let i = 0; i < 2; i++) {
      await assertSucceeds(runTransaction(db, async (tx) => {
        const ref = doc(db, 'contadores', `ats_${OBRA}_20261207`)
        const snap = await tx.get(ref)
        tx.set(ref, { ultimo: ((snap.data()?.ultimo as number) ?? 0) + 1, actualizado: serverTimestamp() }, { merge: true })
      }))
    }
  })

  it('crea el formulario (.add) — form_provider.dart _crearEnFirestore → guardarFormulario', async () => {
    await assertSucceeds(addDoc(collection(comoTec(), 'formularios'), formularioApp()))
  })

  it('persiste numero_formulario — form_provider.dart guardarBorrador', async () => {
    await assertSucceeds(updateDoc(doc(comoTec(), 'formularios', FORM), { numero_formulario: 'ATS-001' }))
  })

  it('guarda data + ubicación — form_provider.dart guardarBorrador (rama de update)', async () => {
    await assertSucceeds(updateDoc(doc(comoTec(), 'formularios', FORM), {
      data: { responsable: 'Técnico Uno', campo: 'otro' },
      ubicacion: { latitud: 4.6, longitud: -74.08, precision: 10 },
    }))
  })

  it('sincroniza colaboradores + firmado — form_provider.dart guardarBorrador', async () => {
    await assertSucceeds(updateDoc(doc(comoTec(), 'formularios', FORM), {
      colaboradores: [{ nombre: 'Colab', cedula: '1', firmado: true }],
      firmado: true,
    }))
  })

  it('completa la firma (firma/selfie/ubicación/fecha/data) — form_provider.dart completarFirma', async () => {
    await assertSucceeds(updateDoc(doc(comoTec(), 'formularios', FORM), {
      firma_url: 'https://x/firma.png', selfie_url: 'https://x/selfie.jpg',
      ubicacion: { latitud: 4.6, longitud: -74.08 }, fecha_firma: new Date().toISOString(),
      firmado: true, data: { responsable: 'Técnico Uno' },
    }))
  })

  it('actualiza pdf_url/pdf_storage_path — core/services/registro_service.dart actualizarPdfUrl', async () => {
    await assertSucceeds(updateDoc(doc(comoTec(), 'formularios', FORM), {
      pdf_url: 'https://x/f.pdf', pdf_storage_path: 'formularios/f.pdf',
    }))
  })

  it('crea el registro legacy (.add) — registro_service.dart crearRegistro sin docId', async () => {
    await assertSucceeds(addDoc(collection(comoTec(), 'registros'), {
      tipo_formulario: 'ats', fecha: Timestamp.now(), obra: 'Subestación Norte', obra_id: OBRA,
      uid_usuario: TEC, nombre_usuario: 'Técnico Uno', pdf_url: 'https://x/f.pdf',
      pdf_storage_path: 'formularios/f.pdf', timestamp_creacion: Timestamp.now(), estado: 'enviado',
    }))
  })

  it('crea el registro idempotente (.doc(id).set merge) la PRIMERA vez — registro_service.dart crearRegistro con docId (outbox)', async () => {
    await assertSucceeds(setDoc(doc(comoTec(), 'registros', FORM), {
      tipo_formulario: 'ats', fecha: Timestamp.now(), uid_usuario: TEC, estado: 'enviado',
    }, { merge: true }))
  })

  it('lee su formulario por id — firestore_service.dart getFormulario / getRevisionSst / getFormularioParaEdicion', async () => {
    await assertSucceeds(getDoc(doc(comoTec(), 'formularios', FORM)))
  })

  it('lista SUS formularios por user_id + orderBy fecha_creacion — registro_service.dart getRegistrosDeUsuario', async () => {
    await assertSucceeds(getDocs(query(
      collection(comoTec(), 'formularios'), where('user_id', '==', TEC), orderBy('fecha_creacion', 'desc'),
    )))
  })

  it('reenvío tras corrección: revision_sst → pendiente + historial — form_provider.dart camposReinicioRevision', async () => {
    await assertSucceeds(updateDoc(doc(comoTec(), 'formularios', FORM_RECHAZADO), {
      revision_sst: { estado: 'pendiente', observacion: null, revisado_por: null },
      corregido_en: Timestamp.now(),
      revision_sst_historial: arrayUnion({ estado: 'rechazado', observacion: 'falta firma', archivado_en: Timestamp.now() }),
    }))
  })
})

describe('app Flutter · notificaciones del técnico', () => {
  it('escucha sus notificaciones por user_id — providers/notificaciones_provider.dart iniciar', async () => {
    await assertSucceeds(getDocs(query(collection(comoTec(), 'notificaciones'), where('user_id', '==', TEC))))
  })

  it('marca una notificación como leída — notificaciones_provider.dart marcarLeida', async () => {
    await assertSucceeds(updateDoc(doc(comoTec(), 'notificaciones', NOTIF), { leido: true }))
  })
})

describe('controles negativos (la batería no es vacía)', () => {
  it('el técnico NO se auto-aprueba un formulario', async () => {
    await assertFails(updateDoc(doc(comoTec(), 'formularios', FORM), {
      revision_sst: { estado: 'aprobado', observacion: null, revisado_por: TEC },
    }))
  })

  it('el técnico NO lee el formulario de otro técnico', async () => {
    await assertFails(getDoc(doc(comoTec(), 'formularios', 'f_tec2')))
  })

  it('el técnico NO se cambia el rol', async () => {
    await assertFails(updateDoc(doc(comoTec(), 'users', TEC), { rol: 'admin' }))
  })
})

// Pantallas `screens/sst/` de la app usadas con rol `sst`: se FIJA el resultado
// actual (no se juzga aquí). Las denegaciones de este bloque ya rigen hoy en
// producción y no las introduce ningún cambio reciente: el bloque existe para
// que un cambio de resultado se note.
describe('app Flutter · pantallas SST dentro de la app (resultado vigente, rol sst)', () => {
  it('lista todos los formularios — historial_registros_screen.dart getTodosRegistros: PASA', async () => {
    await assertSucceeds(getDocs(query(collection(comoSst(), 'formularios'), orderBy('fecha_creacion', 'desc'))))
  })

  it('lista usuarios — gestionar_usuarios_screen.dart getTodosUsuarios: PASA', async () => {
    await assertSucceeds(getDocs(query(collection(comoSst(), 'users'), orderBy('nombre'))))
  })

  it('aprueba / desactiva / asigna obras a un técnico — gestionar_usuarios_screen.dart: PASA', async () => {
    await assertSucceeds(updateDoc(doc(comoSst(), 'users', OTRO_TEC), { estado: 'activo' }))
    await assertSucceeds(updateDoc(doc(comoSst(), 'users', OTRO_TEC), { obras_asignadas: [OBRA] }))
    await assertSucceeds(updateDoc(doc(comoSst(), 'users', OTRO_TEC), { estado: 'inactivo' }))
  })

  it('lista obras activas — gestionar_obras_screen.dart getObrasActivas: PASA', async () => {
    await assertSucceeds(getDocs(query(collection(comoSst(), 'obras'), where('estado', '==', 'activa'))))
  })

  it('crea / cierra obra — gestionar_obras_screen.dart crearObra/cerrarObra: DENEGADO (vigente desde Hotfix A)', async () => {
    await assertFails(addDoc(collection(comoSst(), 'obras'), {
      nombre_sitio: 'X', codigo: 'X', cliente: 'X', nombre_completo: 'X | X | X',
      estado: 'activa', fecha_creacion: serverTimestamp(),
    }))
    await assertFails(updateDoc(doc(comoSst(), 'obras', OBRA), { estado: 'cerrada' }))
  })

  it('crea contratista / cambia su estado — gestionar_contratistas_screen.dart: DENEGADO (vigente: aval de GI)', async () => {
    await assertFails(addDoc(collection(comoSst(), 'contratistas'), {
      nombre: 'Nuevo', nit: '1', estado: 'activo', fecha_creacion: serverTimestamp(),
    }))
    await assertFails(updateDoc(doc(comoSst(), 'contratistas', 'c1'), { estado: 'inactivo' }))
  })
})
