// @vitest-environment node
//
// Batería de las reglas de `turnos_buscador` — EL RASTRO DE LO EXCLUIDO.
//
// La regla está PREPARADA, NO DESPLEGADA (27-dic-2026): entra al turno de
// reglas de la sesión con el propietario. Esta batería es lo que permite
// desplegarla sin estrenarla en producción.
//
// PRINCIPIO DE LA BATERÍA (el mismo de licitaciones): cada vía de DENEGACIÓN
// se prueba con el actor de MÍNIMO PRIVILEGIO QUE CASI PUEDE, no con un
// anónimo. Un 403 anónimo prueba que el catch-all existe, no que la regla por
// rol funcione. Acá el actor que casi puede es `operacion_comercial`: CREA los
// turnos —es quien usa el botón— y aun así NO los lee si los creó otro.
//
// NO forma parte del `npm test` por defecto. Se corre con:
//   npx firebase emulators:exec --project demo-neg --only firestore \
//     "npx vitest run --config vitest.emulator.config.ts src/hooks/sigp/__tests__/turnosBuscadorFirestoreRules.test.ts"

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest'
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore'

const TIMEOUT = 30_000

// ── Actores: uid -> rol de `users/{uid}.rol` ──────────────────────────────
const ROLES = {
  karen: 'operacion_comercial',        // usa el botón: crea turnos
  otro_comercial: 'operacion_comercial', // el mismo rol, otra persona
  giovanny: 'gerencia_general',
  marcela: 'gerencia_administrativa',
  diego: 'director_proyectos',
  root: 'admin',
  paula: 'auxiliar_proyectos',         // gestiona proyectos, NO licitaciones
  sofia: 'sst',
} as const

type Actor = keyof typeof ROLES

/** El turno que creó Karen, sembrado antes de cada caso. */
const TURNO_DE_KAREN = 'turnos_buscador/turno_de_karen'

let env: RulesTestEnvironment

const db = (a: Actor) => env.authenticatedContext(a).firestore()
const dbAnon = () => env.unauthenticatedContext().firestore()

/**
 * Un turno como el que escribirá el botón: identidad, palabras, conteos y el
 * rastro de lo que NO nació, con su motivo tal como se le mostró a la persona.
 * Sin credenciales y sin nada que no estuviera publicado en SECOP.
 */
const turno = (creadoPor: string, extra?: Record<string, unknown>) => ({
  turno_id: 'd6f5a0e4-0a1f-4a2b-9c3d-6e7f8a9b0c1d',
  creado_por: creadoPor,
  creado_en: null,
  palabras: ['mantenimiento', 'acueducto'],
  leidos: 24,
  nuevos: 3,
  ya_estaban: 9,
  excluidos: 10,
  por_verificar: 2,
  malformadas: 0,
  excluidas: [
    {
      entidad: 'COMPUTADORES PARA EDUCAR',
      referencia: 'MIN 18-26',
      objeto: 'Mantenimiento de las estanterías de los centros',
      cuantia_cop: 9_313_496,
      motivo: 'fuera del alcance de NEG por objeto: mobiliario y estantería',
    },
  ],
  ...extra,
})

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-neg',
    firestore: {
      // El test vive en src/hooks/sigp/__tests__/ → la raíz está 4 niveles arriba.
      rules: readFileSync(resolve(__dirname, '../../../../firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  })
}, TIMEOUT)

afterAll(async () => {
  await env.cleanup()
})

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    for (const [uid, rol] of Object.entries(ROLES)) {
      await setDoc(doc(d, 'users', uid), { nombre: uid, rol, estado: 'activo' })
    }
    await setDoc(doc(d, TURNO_DE_KAREN), turno('karen'))
  })
}, TIMEOUT)

// ───────────────────────────── create ─────────────────────────────

describe('turnos_buscador — create', () => {
  it('1. quien gestiona licitaciones crea su turno', async () => {
    await assertSucceeds(
      setDoc(doc(db('karen'), 'turnos_buscador/t1'), turno('karen')))
  }, TIMEOUT)

  it('2. gerencia también crea (puede usar el botón)', async () => {
    await assertSucceeds(
      setDoc(doc(db('giovanny'), 'turnos_buscador/t2'), turno('giovanny')))
  }, TIMEOUT)

  // EL CASO QUE IMPORTA del create: firmar con el uid de otro sería poder
  // atribuirle a alguien un barrido que no hizo, y el rastro se lee para
  // decidir sobre el criterio — su autoría importa.
  it('3. NO se puede crear a nombre de otro, ni entre dos del mismo rol',
    async () => {
      await assertFails(
        setDoc(doc(db('karen'), 'turnos_buscador/t3'), turno('otro_comercial')))
    }, TIMEOUT)

  it('4. sin `turno_id` no se crea: un rastro sin turno no es un rastro',
    async () => {
      await assertFails(
        setDoc(doc(db('karen'), 'turnos_buscador/t4'),
          turno('karen', { turno_id: '' })))
    }, TIMEOUT)

  it('5. un rol que NO gestiona licitaciones no crea, aunque firme bien',
    async () => {
      // `auxiliar_proyectos` gestiona proyectos y es el que más cerca está de
      // poder: trabaja en el panel todos los días y no está en el módulo.
      await assertFails(
        setDoc(doc(db('paula'), 'turnos_buscador/t5'), turno('paula')))
    }, TIMEOUT)

  it('6. anónimo no crea', async () => {
    await assertFails(
      setDoc(doc(dbAnon(), 'turnos_buscador/t6'), turno('karen')))
  }, TIMEOUT)
})

// ────────────────────────────── read ──────────────────────────────

describe('turnos_buscador — read', () => {
  it('7. quien lo creó lee su propio turno', async () => {
    await assertSucceeds(getDoc(doc(db('karen'), TURNO_DE_KAREN)))
  }, TIMEOUT)

  it('8. gerencia general lee cualquier turno', async () => {
    await assertSucceeds(getDoc(doc(db('giovanny'), TURNO_DE_KAREN)))
  }, TIMEOUT)

  it('9. gerencia administrativa lee cualquier turno', async () => {
    await assertSucceeds(getDoc(doc(db('marcela'), TURNO_DE_KAREN)))
  }, TIMEOUT)

  it('10. admin lee cualquier turno', async () => {
    await assertSucceeds(getDoc(doc(db('root'), TURNO_DE_KAREN)))
  }, TIMEOUT)

  // EL CASO QUE IMPORTA del read, y con el actor que casi puede: el MISMO ROL
  // que creó el turno, pero otra persona. El rastro de lo excluido es material
  // de revisión del criterio, no insumo de trabajo diario.
  it('11. otro del MISMO ROL no lee el turno ajeno', async () => {
    await assertFails(getDoc(doc(db('otro_comercial'), TURNO_DE_KAREN)))
  }, TIMEOUT)

  it('12. director de proyectos tampoco: crea pero no revisa criterio ajeno',
    async () => {
      // Está dentro de `gestionaLicitaciones()` — por eso este caso prueba que
      // el read NO se apoyó en ese helper, que habría sido lo cómodo.
      await assertFails(getDoc(doc(db('diego'), TURNO_DE_KAREN)))
    }, TIMEOUT)

  it('13. anónimo no lee', async () => {
    await assertFails(getDoc(doc(dbAnon(), TURNO_DE_KAREN)))
  }, TIMEOUT)
})

// ───────────────────────── update / delete ─────────────────────────

describe('turnos_buscador — nadie edita ni borra', () => {
  // Un rastro que se corrige deja de servir para lo único que sirve. Si un
  // turno quedó mal registrado, lo que vale es el turno siguiente.
  it('14. ni quien lo creó lo edita', async () => {
    await assertFails(updateDoc(doc(db('karen'), TURNO_DE_KAREN), { nuevos: 99 }))
  }, TIMEOUT)

  it('15. ni gerencia general', async () => {
    await assertFails(
      updateDoc(doc(db('giovanny'), TURNO_DE_KAREN), { excluidos: 0 }))
  }, TIMEOUT)

  it('16. ni admin', async () => {
    await assertFails(updateDoc(doc(db('root'), TURNO_DE_KAREN), { leidos: 1 }))
  }, TIMEOUT)

  it('17. ni admin lo borra', async () => {
    await assertFails(deleteDoc(doc(db('root'), TURNO_DE_KAREN)))
  }, TIMEOUT)

  it('18. tampoco se reescribe creando encima del mismo id', async () => {
    // `setDoc` sobre un doc que existe es un UPDATE para las reglas: sin este
    // caso, el camino de «crear otra vez» quedaría sin probar.
    await assertFails(
      setDoc(doc(db('karen'), TURNO_DE_KAREN), turno('karen', { leidos: 0 })))
  }, TIMEOUT)
})
