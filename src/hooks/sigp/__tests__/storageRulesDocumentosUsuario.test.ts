// @vitest-environment node
//
// Documentos personales que el técnico adjunta al registrarse en la app:
// `documentos/{userId}/{cedula|seguridad_social|curso_alturas}.{pdf|jpg}`
// (StorageService.subirDocumentoUsuario). Solo el dueño escribe; leen el dueño
// y quienes administran SST (espejo de puedeAdministrarSST()).
//
//   npx firebase emulators:exec --project demo-neg --only storage,auth \
//     "npx vitest run --config vitest.emulator.config.ts src/hooks/sigp/__tests__/storageRulesDocumentosUsuario.test.ts"

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest'
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { ref, uploadBytes, getBytes, getDownloadURL, getMetadata, deleteObject } from 'firebase/storage'

const TIMEOUT = 30_000
const DUENO = 'tecnico_a'
const OTRO = 'tecnico_b'
const CEDULA = `documentos/${DUENO}/cedula.pdf`
const BYTES = new Uint8Array([37, 80, 68, 70])
const PDF = { contentType: 'application/pdf' }
const JPG = { contentType: 'image/jpeg' }

let env: RulesTestEnvironment

/** Técnico: sin claims (así se registra, todavía pendiente de aprobación). */
const tecnico = (uid: string) => env.authenticatedContext(uid).storage()
const interno = (rol: string) =>
  env.authenticatedContext(`u_${rol}`, { perfil: 'interno', rol }).storage()

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-neg',
    storage: {
      rules: readFileSync(resolve(__dirname, '../../../../storage.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 9199,
    },
  })
}, TIMEOUT)

afterAll(async () => {
  await env.cleanup()
})

beforeEach(async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await uploadBytes(ref(ctx.storage(), CEDULA), BYTES, PDF)
  })
}, TIMEOUT)

describe('el técnico y sus propios documentos', () => {
  it('sube los tres documentos con los nombres que usa la app (pdf o jpg)', async () => {
    for (const nombre of ['cedula', 'seguridad_social', 'curso_alturas']) {
      await assertSucceeds(uploadBytes(ref(tecnico(DUENO), `documentos/${DUENO}/${nombre}.pdf`), BYTES, PDF))
      await assertSucceeds(uploadBytes(ref(tecnico(DUENO), `documentos/${DUENO}/${nombre}.jpg`), BYTES, JPG))
    }
  }, TIMEOUT)

  it('lo vuelve a subir, pide su URL y su metadata, y lo lee', async () => {
    const r = ref(tecnico(DUENO), CEDULA)
    await assertSucceeds(uploadBytes(r, BYTES, PDF))
    await assertSucceeds(getDownloadURL(r))
    await assertSucceeds(getMetadata(r))
    await assertSucceeds(getBytes(r))
  }, TIMEOUT)

  it('no escribe otros nombres, otras extensiones ni subcarpetas', async () => {
    for (const ruta of ['otro.pdf', 'cedula.png', 'cedula.pdf.exe', 'sub/cedula.pdf']) {
      await assertFails(uploadBytes(ref(tecnico(DUENO), `documentos/${DUENO}/${ruta}`), BYTES, PDF))
    }
  }, TIMEOUT)

  it('no lo borra', async () => {
    await assertFails(deleteObject(ref(tecnico(DUENO), CEDULA)))
  }, TIMEOUT)
})

describe('quién más puede leer', () => {
  it.each(['sst', 'admin', 'gestion_integral'])('%s lee, pero no escribe', async (rol) => {
    await assertSucceeds(getBytes(ref(interno(rol), CEDULA)))
    await assertFails(uploadBytes(ref(interno(rol), CEDULA), BYTES, PDF))
  }, TIMEOUT)

  it.each([
    'gerencia_general', 'gerencia_administrativa', 'director_proyectos',
    'operacion_comercial', 'auxiliar_proyectos', 'residente_sst',
  ])('%s no lee ni escribe', async (rol) => {
    await assertFails(getBytes(ref(interno(rol), CEDULA)))
    await assertFails(uploadBytes(ref(interno(rol), CEDULA), BYTES, PDF))
  }, TIMEOUT)

  it('otro técnico, un residente de obra y un anónimo no entran', async () => {
    const residente = env.authenticatedContext('res', { perfil: 'residente_obra', rol: 'residente_obra' }).storage()
    for (const s of [tecnico(OTRO), residente, env.unauthenticatedContext().storage()]) {
      await assertFails(getBytes(ref(s, CEDULA)))
      await assertFails(uploadBytes(ref(s, CEDULA), BYTES, PDF))
    }
  }, TIMEOUT)
})
