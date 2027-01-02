// @vitest-environment node
//
// El turno del buscador guardado solo, contra el emulador y con las reglas
// reales: turno completo, repetido, captcha a mitad, sesión vencida y deshacer.
//
// La regla de `turnos_buscador` todavía no está en `firestore.rules`: acá se le
// agrega una copia mínima para probar el registro, y un caso corre sin ella.
//
// NO forma parte del `npm test` por defecto. Se corre con:
//   npx firebase emulators:exec --project demo-neg --only firestore \
//     "npx vitest run --config vitest.emulator.config.ts src/hooks/sigp/__tests__/entregaSabuesoFirestore.test.ts"

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import {
  Timestamp, collection, doc, getDoc, getDocs, setDoc, updateDoc, type Firestore,
} from 'firebase/firestore'
import { deshacerTurno, guardarEntrega, type LeerFichas } from '../../../utils/sigp/entregaSabueso'
import { repartirRadar, seccionDe } from '../../../utils/sigp/bandejaLicitaciones'
import type { LicitacionConId } from '../../../utils/sigp/bandejaLicitaciones'

const TIMEOUT = 60_000
const AHORA = new Date('2026-12-30T15:00:00Z')
const DESPUES = new Date('2026-12-30T20:00:00Z')

const REGLAS = readFileSync(resolve(__dirname, '../../../../firestore.rules'), 'utf8')
const REGLA_TURNOS = `
    match /turnos_buscador/{turnoId} {
      allow read: if isAuthed() && rolActual() in ['gerencia_general', 'gerencia_administrativa', 'admin'];
      allow create: if gestionaLicitaciones()
                    && request.resource.data.get('creado_por', '') == request.auth.uid;
      allow update, delete: if false;
    }
`
const MARCA = 'match /licitaciones/{licitacionId} {'
// Con o sin la regla ya escrita en el archivo, cada caso monta la suya.
const SIN_REGISTRO = REGLAS.replace(/match \/turnos_buscador\/\{turnoId\} \{[\s\S]*?\n {4}\}/, '')

let env: RulesTestEnvironment

async function montar(conRegistro: boolean) {
  env = await initializeTestEnvironment({
    projectId: 'demo-neg',
    firestore: {
      rules: conRegistro ? SIN_REGISTRO.replace(MARCA, REGLA_TURNOS + '    ' + MARCA) : SIN_REGISTRO,
      host: '127.0.0.1',
      port: 8080,
    },
  })
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.firestore()
    await setDoc(doc(d, 'users', 'karen'), { rol: 'operacion_comercial', estado: 'activo' })
    await setDoc(doc(d, 'users', 'gerente'), { rol: 'gerencia_general', estado: 'activo' })
    await setDoc(doc(d, 'licitaciones', 'viejo'), YA_ESTABA)
  })
}

const db = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore
const sinSesion = () => env.unauthenticatedContext().firestore() as unknown as Firestore

const PLAZO_VIEJO = Timestamp.fromDate(new Date('2027-01-08T22:00:00Z'))
const ntc = (n: number) => `CO1.NTC.900000${n}`
const enlace = (n: number) =>
  `https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=${ntc(n)}`

const YA_ESTABA = {
  numero_proceso: 'VIEJO-1', entidad: { nombre: 'ALCALDIA DE CHIA' }, url_proceso: enlace(1),
  objeto: 'MANTENIMIENTO DE REDES ELÉCTRICAS', estado: 'detectada', activa: true,
  consecutivo: '', responsable_uid: '', creado_por: 'sistema', actualizado_por: 'sistema',
  semaforo_version: 'v1', cronograma: { cierre: PLAZO_VIEJO }, radar: { senal: 'x', terminos: [] },
}

const fila = (n: number, descripcion: string, extra: Record<string, unknown> = {}) => ({
  id_secop: ntc(n), referencia: `PROC-${n}`, referencia_sin_fase: `PROC-${n}`,
  entidad: 'ALCALDIA DE CHIA', descripcion, fase: 'Presentación de oferta', estado: 'Publicado',
  publicacion_iso: '2026-12-28T10:00:00-05:00', ofertas_desde_iso: '2027-01-15T17:00:00-05:00',
  cuantia_cop: 250_000_000, palabra_origen: 'mantenimiento', ...extra,
})

const LOTE = {
  type: 'NEG_SABUESO_LOTE_V1', turno_id: 'turno-1', ok: true, motivo: null,
  palabras_usadas: ['mantenimiento'], avisos: [], cobertura: [],
  procesos: [
    // Ya estaba, con un plazo posterior al guardado.
    fila(1, 'MANTENIMIENTO DE REDES ELÉCTRICAS'),
    // Nuevo.
    fila(2, 'MANTENIMIENTO DE LAS REDES ELÉCTRICAS DE LA SEDE ADMINISTRATIVA'),
    // Nuevo que la ficha muestra firmado.
    fila(3, 'MANTENIMIENTO DE LA SUBESTACIÓN ELÉCTRICA DEL PALACIO MUNICIPAL'),
    // Sin plazo abierto.
    fila(4, 'MANTENIMIENTO DE LA CUBIERTA DEL COLEGIO', { ofertas_desde_iso: null }),
    // Cuantía donde la zona decide y una entidad que no dice dónde: queda en duda.
    fila(5, 'MANTENIMIENTO DE LAS REDES ELÉCTRICAS DE LAS SEDES',
      { entidad: 'UNIDAD DE SERVICIOS ESPECIALES', cuantia_cop: 50_000_000 }),
  ],
}

const sinFichas: LeerFichas = async () => ({ fichas: {}, motivo: null })
const fichaFirmada: LeerFichas = async () => ({
  motivo: null,
  fichas: { [ntc(3)]: { direccion_ejecucion: null, contrato_firmado: true } },
})

const leerTodo = async () => {
  let salida: LicitacionConId[] = []
  await env.withSecurityRulesDisabled(async ctx => {
    const s = await getDocs(collection(ctx.firestore() as unknown as Firestore, 'licitaciones'))
    salida = s.docs.map(d => ({ id: d.id, ...d.data() }) as LicitacionConId)
  })
  return salida.sort((a, b) => a.id.localeCompare(b.id))
}
const contar = async (col: string) => {
  let n = 0
  await env.withSecurityRulesDisabled(async ctx => {
    n = (await getDocs(collection(ctx.firestore() as unknown as Firestore, col))).size
  })
  return n
}
const karen = { uid: 'karen', nombre: 'Karen' }

describe('con el registro de turnos', () => {
  beforeAll(async () => { await montar(true) }, TIMEOUT)
  beforeEach(async () => {
    await env.cleanup()
    await montar(true)
  }, TIMEOUT)
  afterAll(async () => { await env.cleanup() })

  it('turno completo: entran al Radar, nada en la campana y queda el registro', async () => {
    const r = await guardarEntrega(db('karen'), LOTE, karen, fichaFirmada, AHORA)
    expect(r).toMatchObject({ ok: true, fallidos: 0, registrado: true, aviso: null })
    expect(r.creados).toEqual(['puerta_CO1_NTC_9000002', 'puerta_CO1_NTC_9000005'])
    expect(r.fechas.map(f => f.id)).toEqual(['viejo'])

    const docs = await leerTodo()
    const nuevos = docs.filter(d => d.puerta)
    expect(nuevos.map(d => seccionDe(d, '2026-12-30'))).toEqual(['radar', 'radar'])
    const reparto = repartirRadar(nuevos, '2026-12-30', 4)
    expect(reparto.vigentes.map(d => d.numero_proceso)).toEqual(['PROC-2'])
    expect(reparto.porVerificar.map(d => d.numero_proceso)).toEqual(['PROC-5'])
    expect(reparto.porVerificar[0].puerta?.motivo_duda).toContain('la zona decide')
    expect(nuevos.every(d => d.puerta?.turno_id === 'turno-1' && d.puerta.automatico)).toBe(true)
    expect(await contar('notificaciones')).toBe(0)

    const registro = (await getDoc(doc(db('gerente'), 'turnos_buscador', 'turno-1'))).data()
    expect(registro).toMatchObject({ creado_por: 'karen', leidos: 5, excluidos: 2 })
    expect(registro?.excluidas.map((x: { motivo: string }) => x.motivo).join(' | '))
      .toContain('contrato ya firmado')
  }, TIMEOUT)

  it('el mismo turno dos veces no crea ni mueve nada la segunda', async () => {
    await guardarEntrega(db('karen'), LOTE, karen, fichaFirmada, AHORA)
    const antes = await leerTodo()
    const r = await guardarEntrega(db('karen'), LOTE, karen, fichaFirmada, DESPUES)
    expect(r).toMatchObject({ ok: true, creados: [], fechas: [], fallidos: 0 })
    expect(await leerTodo()).toEqual(antes)
    expect(await contar('turnos_buscador')).toBe(1)
  }, TIMEOUT)

  it('captcha a mitad de las fichas: guarda lo que hay y lo dice', async () => {
    const r = await guardarEntrega(
      db('karen'), LOTE, karen, async () => ({ fichas: {}, motivo: 'captcha' }), AHORA)
    expect(r).toMatchObject({ ok: true, aviso: 'captcha' })
    expect(r.creados).toHaveLength(3)
  }, TIMEOUT)

  it('con la sesión vencida no escribe nada, y al entrar se completa', async () => {
    await expect(guardarEntrega(sinSesion(), LOTE, karen, sinFichas, AHORA)).rejects.toThrow()
    expect(await contar('licitaciones')).toBe(1)
    const r = await guardarEntrega(db('karen'), LOTE, karen, sinFichas, AHORA)
    expect(r.ok).toBe(true)
    expect(await contar('licitaciones')).toBe(4)
  }, TIMEOUT)

  it('lo que entró se puede trabajar: admitir y registrar la manifestación', async () => {
    await guardarEntrega(db('karen'), LOTE, karen, sinFichas, AHORA)
    const ref = doc(db('karen'), 'licitaciones', 'puerta_CO1_NTC_9000002')
    const sello = { actualizado_por: 'karen', actualizado_en: Timestamp.fromDate(DESPUES) }
    await updateDoc(ref, {
      'cronograma.manifestacion': PLAZO_VIEJO,
      manifestacion_registro: { por: 'karen', en: Timestamp.fromDate(DESPUES), fuente: 'portal' },
      ...sello,
    })
    await updateDoc(ref, { estado: 'en_evaluacion', revisado_por: 'karen', ...sello })
    expect((await getDoc(ref)).data()?.estado).toBe('en_evaluacion')
  }, TIMEOUT)

  it('deshacer retira lo que nadie tocó, devuelve el plazo y no borra', async () => {
    await guardarEntrega(db('karen'), LOTE, karen, fichaFirmada, AHORA)
    // Alguien tocó uno de los dos.
    await updateDoc(doc(db('karen'), 'licitaciones', 'puerta_CO1_NTC_9000005'), {
      objeto: 'CORREGIDO A MANO',
      actualizado_por: 'karen', actualizado_en: Timestamp.fromDate(DESPUES),
    })

    const r = await deshacerTurno(db('gerente'), 'turno-1', { uid: 'gerente' }, DESPUES)
    expect(r).toEqual({ retirados: 1, conservados: 1, fechas_devueltas: 1, fallidos: 0 })
    const porId = Object.fromEntries((await leerTodo()).map(d => [d.id, d]))
    expect(porId.puerta_CO1_NTC_9000002).toMatchObject({
      estado: 'descartada', activa: false, puerta: { deshecho: { por: 'gerente' } },
    })
    expect(porId.puerta_CO1_NTC_9000005.estado).toBe('detectada')
    expect(porId.viejo.cronograma.cierre?.toMillis()).toBe(PLAZO_VIEJO.toMillis())

    // Repetirlo no cambia nada, y una entrega atrasada tampoco lo revive.
    expect(await deshacerTurno(db('gerente'), 'turno-1', { uid: 'gerente' }, DESPUES))
      .toMatchObject({ retirados: 0 })
    const otra = await guardarEntrega(db('karen'), LOTE, karen, fichaFirmada, DESPUES)
    expect(otra.creados).toEqual([])
  }, TIMEOUT)
})

describe('sin la regla del registro', () => {
  beforeAll(async () => { await montar(false) }, TIMEOUT)
  afterAll(async () => { await env.cleanup() })

  it('el turno entra igual y dice que no quedó registrado', async () => {
    const r = await guardarEntrega(db('karen'), LOTE, karen, sinFichas, AHORA)
    expect(r).toMatchObject({ ok: true, registrado: false, fallidos: 0 })
    expect(r.creados).toHaveLength(3)
  }, TIMEOUT)
})
