// @vitest-environment node
//
// Reglas de `verificaciones_sst/{id}.observacion_contratista`: la única parte
// del doc pensada para salir hacia el contratista.
//
// Cada denegación rompe UNA sola cosa de una escritura que en su control
// positivo sí pasa. NO forma parte de `npm test`:
//   npx firebase emulators:exec --project demo-neg --only firestore \
//     "npx vitest run --config vitest.emulator.config.ts src/hooks/sigp/__tests__/notaContratistaFirestoreRules.test.ts"
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest'
import {
  initializeTestEnvironment, assertSucceeds, assertFails, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc, deleteField, arrayUnion, Timestamp } from 'firebase/firestore'

const TIMEOUT = 30_000
const ROLES = {
  ingrid: 'gestion_integral', sofia: 'sst', ramiro: 'residente_sst', root: 'admin',
  marcela: 'gerencia_administrativa', giovanny: 'gerencia_general',
  diego: 'director_proyectos', cesar: 'residente_obra', tomas: 'tecnico',
} as const
type Actor = keyof typeof ROLES

const REF = 'verificaciones_sst/p1__c1'
let env: RulesTestEnvironment
const db = (a: Actor) => env.authenticatedContext(a).firestore()

const proyeccion = (extra: Record<string, unknown> = {}) => ({
  proyecto_id: 'p1', consecutivo: 'PRY-2026-040', nombre_sitio: 'Sitio',
  contratista_id: 'c1', contratista_nombre: 'Contratista', estado: 'facturado', ...extra,
})

/** La escritura de la pantalla al marcar "con novedad". */
const novedad = (a: Actor, nota: unknown) => {
  const ahora = Timestamp.now()
  return {
    sst_gate: { estado: 'con_novedad', verificado_por: a, fecha: ahora, observacion: 'interna' },
    fecha_actualizacion: ahora,
    historial: arrayUnion({ de: 'pendiente', a: 'con_novedad', por: a, fecha: ahora, motivo: 'interna' }),
    observacion_contratista: nota,
  }
}
const soloNota = (nota: unknown) => ({ observacion_contratista: nota, fecha_actualizacion: Timestamp.now() })
const sembrar = (extra: Record<string, unknown> = {}) =>
  env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), REF), proyeccion(extra)) })

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-neg-nota',
    firestore: { rules: readFileSync(resolve(__dirname, '../../../../firestore.rules'), 'utf8') },
  })
}, TIMEOUT)
afterAll(async () => { await env?.cleanup() })
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async ctx => {
    const admin = ctx.firestore()
    for (const [uid, rol] of Object.entries(ROLES)) {
      await setDoc(doc(admin, `users/${uid}`), { rol, estado: 'activo' })
    }
  })
  await sembrar()
})

describe('observacion_contratista — permitido', () => {
  for (const a of ['sofia', 'ramiro', 'ingrid'] as Actor[]) {
    it(`${ROLES[a]} marca con novedad y escribe la nota`, async () => {
      await assertSucceeds(updateDoc(doc(db(a), REF), novedad(a, 'Faltan permisos')))
    }, TIMEOUT)
  }
  for (const a of ['sofia', 'ingrid', 'root'] as Actor[]) {
    it(`${ROLES[a]} corrige solo la nota`, async () => {
      await assertSucceeds(updateDoc(doc(db(a), REF), soloNota('Corregida')))
    }, TIMEOUT)
  }
  it('500 caracteres exactos', async () => {
    await assertSucceeds(updateDoc(doc(db('sofia'), REF), soloNota('a'.repeat(500))))
  }, TIMEOUT)
  it('borrar la nota', async () => {
    await sembrar({ observacion_contratista: 'vieja' })
    await assertSucceeds(updateDoc(doc(db('sofia'), REF), soloNota(deleteField())))
  }, TIMEOUT)
  it('marcar el gate SIN tocar la nota sigue funcionando (panel sin actualizar)', async () => {
    const { observacion_contratista: _, ...sin } = novedad('sofia', '')
    await assertSucceeds(updateDoc(doc(db('sofia'), REF), sin))
  }, TIMEOUT)
})

describe('observacion_contratista — no sobrevive a un cambio de estado', () => {
  const gateDe = (estado: string) => ({ sst_gate: { estado, verificado_por: 'sofia', fecha: Timestamp.now() } })
  /** Lo que escribe un panel SIN actualizar: el gate, sin mencionar la nota. */
  const viejo = (de: string, a: string) => {
    const ahora = Timestamp.now()
    return {
      sst_gate: { estado: a, verificado_por: 'sofia', fecha: ahora, ...(a === 'con_novedad' ? { observacion: 'interna' } : {}) },
      fecha_actualizacion: ahora,
      historial: arrayUnion({ de, a, por: 'sofia', fecha: ahora, motivo: 'interna' }),
    }
  }
  for (const [de, a] of [['con_novedad', 'al_dia'], ['al_dia', 'con_novedad']]) {
    it(`${de} → ${a} con nota previa: hay que cambiarla o borrarla`, async () => {
      await sembrar({ ...gateDe(de), observacion_contratista: 'del estado anterior' })
      await assertFails(updateDoc(doc(db('sofia'), REF), viejo(de, a)))
      await assertSucceeds(updateDoc(doc(db('sofia'), REF), { ...viejo(de, a), observacion_contratista: 'nueva' }))
    }, TIMEOUT)
    it(`${de} → ${a} borrando la nota`, async () => {
      await sembrar({ ...gateDe(de), observacion_contratista: 'del estado anterior' })
      await assertSucceeds(updateDoc(doc(db('sofia'), REF), { ...viejo(de, a), observacion_contratista: deleteField() }))
    }, TIMEOUT)
  }
  it('sin nota previa el panel viejo sigue marcando', async () => {
    await sembrar(gateDe('con_novedad'))
    await assertSucceeds(updateDoc(doc(db('sofia'), REF), viejo('con_novedad', 'al_dia')))
  }, TIMEOUT)
})

describe('observacion_contratista — denegado', () => {
  for (const a of ['marcela', 'giovanny', 'diego', 'cesar', 'tomas'] as Actor[]) {
    it(`${ROLES[a]} no la escribe`, async () => {
      await assertFails(updateDoc(doc(db(a), REF), soloNota('x')))
    }, TIMEOUT)
  }
  it('sin sesión', async () => {
    await assertFails(updateDoc(doc(env.unauthenticatedContext().firestore(), REF), soloNota('x')))
  }, TIMEOUT)
  it('501 caracteres', async () => {
    await assertFails(updateDoc(doc(db('sofia'), REF), soloNota('a'.repeat(501))))
    await assertFails(updateDoc(doc(db('sofia'), REF), novedad('sofia', 'a'.repeat(501))))
  }, TIMEOUT)
  it('vacía, solo espacios o que no es texto', async () => {
    for (const mala of ['', '   ', 7, { t: 'x' }, ['x']]) {
      await assertFails(updateDoc(doc(db('sofia'), REF), soloNota(mala)))
    }
  }, TIMEOUT)
  it('admin no puede colar el gate junto con la nota', async () => {
    await assertFails(updateDoc(doc(db('root'), REF), novedad('root', 'x')))
  }, TIMEOUT)
  it('la nota no abre la puerta a otros campos', async () => {
    await assertFails(updateDoc(doc(db('sofia'), REF), { ...soloNota('x'), contratista_nombre: 'Otro' }))
    await assertFails(updateDoc(doc(db('root'), REF), { ...soloNota('x'), estado: 'cerrado' }))
  }, TIMEOUT)
  it('doc legacy migrado: ni admin', async () => {
    await sembrar({ migrada_a: ['p1__c1'] })
    await assertFails(updateDoc(doc(db('root'), REF), soloNota('x')))
    await assertFails(updateDoc(doc(db('sofia'), REF), soloNota('x')))
  }, TIMEOUT)
  it('técnicos y residentes de obra no leen el doc (ni la nota ni la interna)', async () => {
    await assertFails(getDoc(doc(db('tomas'), REF)))
    await assertFails(getDoc(doc(db('cesar'), REF)))
  }, TIMEOUT)
})
