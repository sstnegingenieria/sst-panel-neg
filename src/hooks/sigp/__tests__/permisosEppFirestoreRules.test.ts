// @vitest-environment node
//
// Permisos del módulo Actas de entrega de EPP, probados por COMPORTAMIENTO contra el
// emulador: quién puede leer, crear, firmar, y que nadie modifica un acta ya firmada.
//
// Sustituye a la comprobación textual que vivía en types/sigp/__tests__/permisosEpp.test.ts
// (recortaba firestore.rules desde `match /catalogo_epp/` hasta el comentario CATCH-ALL y
// exigía que TODO lo recortado citara gestionaEpp(): cualquier bloque nuevo agregado antes
// del CATCH-ALL la rompía sin que cambiara nada de EPP). Aquí no se lee el texto de las
// reglas: se cargan en el emulador y se intenta cada operación.
//
// La expectativa sale de la UI (ROLES_GESTIONA_EPP), así que sigue siendo el espejo
// UI ⟷ reglas: si alguien separa las dos listas, falla el rol que quedó distinto.
//
// La batería exhaustiva de payloads (forma del acta, historial, anulación) está en
// actasEppFirestoreRules.test.ts.
//
// NO forma parte del `npm test` por defecto. Se corre con:
//   npx firebase emulators:exec --project demo-neg --only firestore \
//     "npx vitest run --config vitest.emulator.config.ts src/hooks/sigp/__tests__/permisosEppFirestoreRules.test.ts"
// FIRESTORE_RULES_PATH permite apuntar a una COPIA de las reglas (para probar que un
// bloque ajeno no altera el resultado).

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest'
import {
  initializeTestEnvironment, assertSucceeds, assertFails, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs,
  arrayUnion, Timestamp, type Firestore,
} from 'firebase/firestore'
import { ROLES_GESTIONA_EPP } from '../../../types/sigp/permisos'
import { ROLES_PANEL_WEB } from '../../../types/sigp/roles'

const PROYECTO = 'demo-neg-permisos-epp'
// Todos los roles del panel + los de campo que tienen cuenta pero no panel.
const ROLES: string[] = [...ROLES_PANEL_WEB, 'tecnico', 'residente_obra', 'contratista']
const gestiona = (rol: string) => (ROLES_GESTIONA_EPP as string[]).includes(rol)
// El catálogo (sin datos personales) lo lee todo el personal del panel; cliente_final no.
const leeCatalogo = (rol: string) => (ROLES_PANEL_WEB as string[]).includes(rol) && rol !== 'cliente_final'
const uidDe = (rol: string) => `u_${rol}`

let env: RulesTestEnvironment
const cache = new Map<string, Firestore>()
const db = (rol: string): Firestore => {
  let f = cache.get(rol)
  if (!f) { f = env.authenticatedContext(uidDe(rol)).firestore() as unknown as Firestore; cache.set(rol, f) }
  return f
}
const anonimo = (): Firestore => env.unauthenticatedContext().firestore() as unknown as Firestore

// ── Fábricas (payloads válidos: lo único que cambia entre casos es QUIÉN intenta) ──
const ahora = () => Timestamp.now()
const FIRMA = 'data:image/png;base64,iVBORw0KGgo' + 'A'.repeat(301)
const OTRA_FIRMA = 'data:image/png;base64,iVBORw0KGgo' + 'B'.repeat(301)
const entrada = (por: string, extra: Record<string, unknown>) => ({ fecha: ahora(), por, por_nombre: por, ...extra })

const acta = (uid: string, extra: Record<string, unknown> = {}) => ({
  colaborador: { fuente: 'directo', ref_id: 'emp_1', nombre: 'Juan Pérez', cedula: '1012345678', cargo: 'Técnico' },
  items: [{ nombre: 'Casco blanco dieléctrico', especificacion: 'Tipo II', cantidad: 1, unidad: '1' }],
  firmantes_empresa: [{ nombre: 'Pedro Rodríguez', cargo: 'Director general' }],
  fecha: ahora(),
  clausulas_version: 'v1',
  estado: 'borrador',
  firmado: false,
  entregado_por: uid, entregado_por_nombre: uid,
  creado_por: uid, creado_por_nombre: uid,
  fecha_creacion: ahora(),
  historial: [entrada(uid, { a: 'borrador' })],
  ...extra,
})
const actaFirmada = (uid: string) => acta(uid, {
  estado: 'firmada', firmado: true, firma_colaborador: FIRMA, firma_hash: 'a'.repeat(64), fecha_firma: ahora(),
  historial: [entrada(uid, { a: 'borrador' }), entrada(uid, { de: 'borrador', a: 'firmada' })],
})
const firmar = (uid: string) => ({
  estado: 'firmada', firmado: true, firma_colaborador: FIRMA, firma_hash: 'a'.repeat(64),
  fecha_firma: ahora(), fecha_actualizacion: ahora(),
  historial: arrayUnion(entrada(uid, { de: 'borrador', a: 'firmada' })),
})
const anular = (uid: string, extra: Record<string, unknown> = {}) => ({
  estado: 'anulada',
  anulacion: { fecha: ahora(), por: uid, por_nombre: uid, motivo: 'Entrega registrada por error.' },
  fecha_actualizacion: ahora(),
  historial: arrayUnion(entrada(uid, { de: 'firmada', a: 'anulada' })),
  ...extra,
})
const itemCatalogo = (uid: string) => ({
  nombre: 'Casco blanco dieléctrico', especificacion: 'Tipo II', unidad: '1',
  cantidad_default: 1, activo: true, creado_por: uid, fecha_creacion: ahora(),
  actualizado_por: uid, fecha_actualizacion: ahora(),
})

beforeAll(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':')
  const reglas = process.env.FIRESTORE_RULES_PATH ?? resolve(__dirname, '../../../../firestore.rules')
  env = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: { rules: readFileSync(reglas, 'utf8'), host, port: Number(port) },
  })
}, 60_000)
afterAll(async () => { await env?.cleanup() })

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore()
    for (const rol of ROLES) await setDoc(doc(d, 'users', uidDe(rol)), { nombre: rol, rol, estado: 'activo' })
    await setDoc(doc(d, 'actas_epp/borrador'), acta('u_gestion_integral'))
    await setDoc(doc(d, 'actas_epp/firmada'), actaFirmada('u_gestion_integral'))
    await setDoc(doc(d, 'catalogo_epp/casco'), itemCatalogo('u_gestion_integral'))
  })
}, 60_000)

const esperado = (permitido: boolean, op: Promise<unknown>) => (permitido ? assertSucceeds(op) : assertFails(op))

describe('la lista de la UI es la que la regla aplica', () => {
  it('ROLES_GESTIONA_EPP tiene al menos un rol y no son todos', () => {
    // Sin esto, una lista vacía (o total) haría pasar la matriz sin probar nada.
    if (!ROLES.some(gestiona) || ROLES.every(gestiona)) throw new Error('matriz degenerada')
  })
})

describe.each(ROLES)('rol %s', (rol) => {
  const uid = uidDe(rol)
  const puede = gestiona(rol)

  it(`${puede ? 'SÍ' : 'NO'} lee ni lista actas (llevan la cédula)`, async () => {
    await esperado(puede, getDoc(doc(db(rol), 'actas_epp/borrador')))
    await esperado(puede, getDocs(collection(db(rol), 'actas_epp')))
  })

  it(`${puede ? 'SÍ' : 'NO'} crea un acta`, async () => {
    await esperado(puede, setDoc(doc(db(rol), 'actas_epp', `nueva_${rol}`), acta(uid)))
  })

  it(`${puede ? 'SÍ' : 'NO'} firma un borrador`, async () => {
    await esperado(puede, updateDoc(doc(db(rol), 'actas_epp/borrador'), firmar(uid)))
  })

  it('después de firmada NADIE cambia el contenido ni la firma, ni la reabre, ni la borra', async () => {
    const ref = doc(db(rol), 'actas_epp/firmada')
    const traza = (a: string) => arrayUnion(entrada(uid, { de: 'firmada', a }))
    await assertFails(updateDoc(ref, { items: [{ nombre: 'Otro', cantidad: 9, unidad: '1' }], historial: traza('firmada') }))
    await assertFails(updateDoc(ref, { 'colaborador.cedula': '999', historial: traza('firmada') }))
    await assertFails(updateDoc(ref, { firma_colaborador: OTRA_FIRMA, historial: traza('firmada') }))
    await assertFails(updateDoc(ref, { estado: 'borrador', firmado: false, historial: traza('borrador') }))
    // Anular está permitido, pero no sirve de puerta para reescribir lo firmado.
    await assertFails(updateDoc(ref, anular(uid, { firma_colaborador: OTRA_FIRMA })))
    await assertFails(updateDoc(ref, anular(uid, { items: [] })))
    await assertFails(deleteDoc(ref))
  })

  it(`${puede ? 'SÍ' : 'NO'} anula una firmada con motivo (la única salida)`, async () => {
    await esperado(puede, updateDoc(doc(db(rol), 'actas_epp/firmada'), anular(uid)))
  })

  it(`catálogo: ${leeCatalogo(rol) ? 'lee' : 'no lee'}, ${puede ? 'escribe' : 'no escribe'}, nadie borra`, async () => {
    await esperado(leeCatalogo(rol), getDoc(doc(db(rol), 'catalogo_epp/casco')))
    await esperado(puede, setDoc(doc(db(rol), 'catalogo_epp', `nuevo_${rol}`), itemCatalogo(uid)))
    await esperado(puede, updateDoc(doc(db(rol), 'catalogo_epp/casco'), {
      especificacion: 'Otra', actualizado_por: uid, fecha_actualizacion: ahora(),
    }))
    await assertFails(deleteDoc(doc(db(rol), 'catalogo_epp/casco')))
  })
})

describe('sin sesión', () => {
  it('no lee, no crea, no firma, no anula; tampoco el catálogo', async () => {
    const a = anonimo()
    await assertFails(getDoc(doc(a, 'actas_epp/borrador')))
    await assertFails(setDoc(doc(a, 'actas_epp/anon'), acta('anon')))
    await assertFails(updateDoc(doc(a, 'actas_epp/borrador'), firmar('anon')))
    await assertFails(updateDoc(doc(a, 'actas_epp/firmada'), anular('anon')))
    await assertFails(getDoc(doc(a, 'catalogo_epp/casco')))
  })
})
