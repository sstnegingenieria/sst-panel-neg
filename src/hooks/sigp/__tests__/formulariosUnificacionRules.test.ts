// @vitest-environment node
//
// Campos del PDF único de los permisos (`pdf_unificado_*`, `unificacion`,
// `unificacion_historial`): los escribe SOLO la Cloud Function (Admin SDK).
// Ningún cliente —dueño ni revisor— los crea, cambia ni borra, y todo lo demás
// sigue igual.
//
//   npx firebase emulators:exec --project demo-neg --only firestore \
//     "npx vitest run --config vitest.emulator.config.ts src/hooks/sigp/__tests__/formulariosUnificacionRules.test.ts"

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
  addDoc, arrayUnion, collection, deleteField, doc, getDoc, setDoc, updateDoc,
} from 'firebase/firestore'

const TIMEOUT = 30_000
const RUTA_REGLAS = resolve(__dirname, '../../../../firestore.rules')

const TEC = 'tec_unif'
const SST = 'sst_unif'
const ADMIN = 'admin_unif'
const FORM = 'permiso_nuevo'
const UNIFICADO = 'permiso_unificado'

let env: RulesTestEnvironment
const como = (uid: string) => env.authenticatedContext(uid, { email: `${uid}@test.dev` }).firestore()

const permiso = () => ({
  tipo: 'permiso_alturas', user_id: TEC, user_nombre: 'Técnico', data: { fase_permiso: 'apertura' },
  pdf_url: 'https://x/a.pdf',
})
const deLaFuncion = {
  pdf_unificado_url: 'https://x/u.pdf',
  pdf_unificado_storage_path: 'permisos_unificados/p/k/unificado.pdf',
  pdf_unificado_sha256: 'ab',
  unificacion: { estado: 'ok', clave: 'k' },
  unificacion_historial: [{ estado: 'revisar' }],
}
const CAMPOS = Object.keys(deLaFuncion) as (keyof typeof deLaFuncion)[]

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
    for (const [uid, rol] of [[TEC, 'tecnico'], [SST, 'sst'], [ADMIN, 'admin']]) {
      await setDoc(doc(d, 'users', uid), { nombre: uid, estado: 'activo', rol })
    }
    await setDoc(doc(d, 'formularios', FORM), permiso())
    await setDoc(doc(d, 'formularios', UNIFICADO), { ...permiso(), ...deLaFuncion })
  })
}, TIMEOUT)

describe.each([['el dueño', TEC], ['SST', SST], ['admin', ADMIN]])('campos de unificación · %s', (_n, uid) => {
  it.each(CAMPOS)('no puede añadir %s', async (campo) => {
    await assertFails(updateDoc(doc(como(uid), 'formularios', FORM), { [campo]: deLaFuncion[campo] }))
  })

  it.each(CAMPOS)('no puede cambiar %s', async (campo) => {
    await assertFails(updateDoc(doc(como(uid), 'formularios', UNIFICADO), { [campo]: 'otro' }))
  })

  it.each(CAMPOS)('no puede borrar %s', async (campo) => {
    await assertFails(updateDoc(doc(como(uid), 'formularios', UNIFICADO), { [campo]: deleteField() }))
  })

  it('no puede colarlos junto a un cambio permitido, ni por ruta anidada', async () => {
    const ref = doc(como(uid), 'formularios', UNIFICADO)
    await assertFails(updateDoc(ref, { descargado_sst: true, 'unificacion.estado': 'revisar' }))
    await assertFails(updateDoc(ref, { unificacion_historial: arrayUnion({ estado: 'ok' }) }))
  })

  it('no puede reemplazar el documento entero quitándolos', async () => {
    await assertFails(setDoc(doc(como(uid), 'formularios', UNIFICADO), permiso()))
  })
})

describe('lo de siempre sigue funcionando sobre un permiso ya unificado', () => {
  const ref = (uid: string) => doc(como(uid), 'formularios', UNIFICADO)

  it('lo leen el dueño y SST', async () => {
    await assertSucceeds(getDoc(ref(TEC)))
    await assertSucceeds(getDoc(ref(SST)))
  })

  it('el dueño publica cierre, corrige la apertura y reenvía a revisión', async () => {
    await assertSucceeds(updateDoc(ref(TEC), {
      pdf_cierre_url: 'https://x/c.pdf', pdf_cierre_storage_path: 'pdfs/c.pdf', 'data.fase_permiso': 'completado',
    }))
    await assertSucceeds(updateDoc(ref(TEC), {
      pdf_url: 'https://x/a2.pdf', pdf_apertura_url: 'https://x/a2.pdf',
      versiones_apertura: arrayUnion({ pdf_url: 'https://x/a.pdf' }),
    }))
    await assertSucceeds(updateDoc(ref(TEC), { revision_sst: { estado: 'pendiente' } }))
  })

  it('el dueño sigue sin poder aprobarse', async () => {
    await assertFails(updateDoc(ref(TEC), { revision_sst: { estado: 'aprobado' } }))
  })

  it('SST aprueba y marca la descarga', async () => {
    await assertSucceeds(updateDoc(ref(SST), { revision_sst: { estado: 'aprobado' } }))
    await assertSucceeds(updateDoc(ref(SST), { descargado_sst: true, fecha_descarga: 'hoy' }))
  })

  it('el dueño crea formularios como antes, pero no con campos de unificación', async () => {
    const coleccion = collection(como(TEC), 'formularios')
    await assertSucceeds(addDoc(coleccion, permiso()))
    for (const campo of CAMPOS) {
      await assertFails(addDoc(coleccion, { ...permiso(), [campo]: deLaFuncion[campo] }))
    }
  })
})
