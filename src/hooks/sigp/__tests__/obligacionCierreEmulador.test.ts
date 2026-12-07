// @vitest-environment node
//
// LA OBLIGACIÓN DE CIERRE, CONTRA LA EMULATOR SUITE.
//
// Las pruebas puras de `obligacionCierre.test.ts` fijan el criterio (días
// hábiles, niveles, idempotencia). Esta batería corre la FUNCIÓN REAL
// (`corridaDeLaObligacion` de functions-radar/src/obligacion.ts, con el Admin
// SDK contra el emulador) sobre documentos reales de Firestore, y verifica los
// seis escenarios que el punto 6 exige demostrar:
//
//   1. Un proceso en `detectada` —NO en `manifestada`— que cruza el umbral
//      genera el aviso. (El caso que motivó todo esto nunca salió de
//      `detectada`: vigilar solo `manifestada` lo habría dejado pasar.)
//   2. El aviso NO se apaga con «visto»: marcar `leido: true` y volver a
//      correr al día hábil siguiente vuelve a sonar. Lo apaga SOLO un
//      movimiento con nombre: presentar, o descartar con motivo y autor.
//   3. El destinatario se resuelve POR ROL: se cambia la persona del rol sin
//      tocar el aviso y el aviso llega a la persona nueva.
//   4. El FESTIVO mueve el umbral un día antes que el conteo lunes–viernes.
//   5. Un proceso SIN fecha de cierre no genera aviso y aparece en un contador
//      DECLARADO — no en el silencio.
//   6. Un rol sin usuario activo no pierde el aviso: queda registrado y llega
//      a `admin` (y si no queda nadie, la corrida lo declara `canal_roto`).
//
// Cómo correrla sola:
//   npx firebase emulators:exec --project demo-neg --only functions,firestore,auth,storage \
//     "npx vitest run --config vitest.emulator.config.ts src/hooks/sigp/__tests__/obligacionCierreEmulador.test.ts"
//
// ESTE ARCHIVO ESTÁ EXCLUIDO DEL `tsc` DE LA RAÍZ, a propósito: importa el
// Admin SDK por `functions-radar/src/adminPruebas`, y TypeScript sigue ese
// import hasta `firebase-admin`, que no está en la instalación de la raíz.
// Antes de excluirlo, `npm run build` fallaba en CI con nueve TS2307 aunque
// pasara en un worktree con `functions-radar/` instalado. Su tipado NO se
// perdió: vive en `tsconfig.emulator.json` → `npm run typecheck:emulator`.
//
// El tiempo se congela con fake timers SOLO sobre `Date`: así la corrida real
// calcula `hoyIso` con su propio `isoEnBogota(new Date())` — el código que se
// despliega, sin parámetros de prueba.
import { readFileSync } from 'node:fs'
import { describe, it, beforeAll, afterAll, expect, vi } from 'vitest'
import {
  initializeTestEnvironment, assertFails, assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore'
// El Admin SDK llega por el puente de functions-radar: sembrar y leer con el
// MISMO privilegio y el MISMO SDK que usa la funcion real.
import { getFirestore, Timestamp } from '../../../../functions-radar/src/adminPruebas'
import type { Firestore } from '../../../../functions-radar/src/adminPruebas'
import {
  rutaAvisoLicitacion, RUTA_ESTADO_OBLIGACION,
} from '../../../utils/sigp/obligacionRutas'
import {
  TIPO_AVISO_CIERRE, type ProyeccionAviso, type ResumenObligacion,
} from '../../../utils/sigp/obligacionCierre'
import { diasHabilesEntre } from '../../../utils/sigp/ventanaLicitacion'
import { festivosEntre } from '../../../utils/sigp/obligacionCierre'

// El Admin SDK de la función necesita saber a qué proyecto habla; el emulador
// lo inyecta por FIRESTORE_EMULATOR_HOST. Se fija ANTES de importar el módulo
// (su cuerpo llama `initializeApp()` al cargarse).
process.env.GCLOUD_PROJECT ??= 'demo-neg'
process.env.GOOGLE_CLOUD_PROJECT ??= 'demo-neg'
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080'

let correr: () => Promise<void>
let env: RulesTestEnvironment
let adb: Firestore

/** Un dia civil colombiano como el instante que el panel guarda (medianoche Bogota). */
const cierreDe = (iso: string) => Timestamp.fromDate(new Date(iso + 'T05:00:00.000Z'))

/** Congela el reloj en la tarde de Bogota de ese dia. */
const hoyEs = (iso: string) => vi.setSystemTime(new Date(iso + 'T17:00:00.000Z'))

const sembrarLicitacion = (id: string, campos: Record<string, unknown>) =>
  adb.doc('licitaciones/' + id).set({
    consecutivo: 'LIC-2026-' + id,
    numero_proceso: 'FA-SA-' + id,
    entidad: { nombre: 'Fuerza Aeroespacial Colombiana' },
    objeto: 'Mantenimiento de subestacion electrica',
    ...campos,
  })

const sembrarUsuario = (uid: string, rol: string, estado = 'activo') =>
  adb.doc('users/' + uid).set({
    rol, estado, nombre: 'Persona ' + uid, email: uid + '@neg.com',
    celular: '3001234567', cedula: '1098765432',
  })

/** Los avisos escritos para una licitacion, en toda la coleccion. */
type AvisoLeido = Record<string, unknown> & { id: string }

const avisosDe = async (licitacionId: string): Promise<AvisoLeido[]> => {
  const snap = await adb.collection('notificaciones')
    .where('licitacion_id', '==', licitacionId).get()
  return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id }))
}

const cuantasNotificaciones = async () =>
  (await adb.collection('notificaciones').get()).size

const proyeccionDe = async (licitacionId: string) => {
  const s = await adb.doc(rutaAvisoLicitacion(licitacionId)).get()
  return s.exists ? (s.data() as ProyeccionAviso) : null
}

const ultimoResumen = async () => {
  const s = await adb.doc(RUTA_ESTADO_OBLIGACION).get()
  return (s.data() as { ultimo_resumen: ResumenObligacion }).ultimo_resumen
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-neg',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  })
  const mod = await import('../../../../functions-radar/src/obligacion')
  correr = mod.corridaDeLaObligacion
  adb = getFirestore()
}, 120000)

afterAll(async () => {
  vi.useRealTimers()
  await env?.cleanup()
})

// ───────────────────────────────────────────────────────────────────────────
// LA LÍNEA DE TIEMPO. Los tests de este bloque son UNA historia en orden:
// viernes 4 → lunes 7 → miércoles 9 de diciembre de 2026, con el festivo del
// martes 8 (Inmaculada Concepción) en medio.
// ───────────────────────────────────────────────────────────────────────────
describe('la obligación de cierre, día por día', () => {
  beforeAll(async () => {
    await env.clearFirestore()
    vi.useFakeTimers({ toFake: ['Date'] })

    // El caso que motivó el punto: nunca salió de `detectada`.
    await sembrarLicitacion('catam', { estado: 'detectada', cronograma: { cierre: cierreDe('2026-12-10') } })
    // Un día más allá: con el festivo son 4 días hábiles → todavía no avisa.
    await sembrarLicitacion('lejos', { estado: 'en_evaluacion', cronograma: { cierre: cierreDe('2026-12-11') } })
    // Cierra el lunes: el viernes está a 1 día hábil → T1 (escalado).
    await sembrarLicitacion('manana', { estado: 'manifestada', cronograma: { cierre: cierreDe('2026-12-07') } })
    await sembrarLicitacion('olvidada', { estado: 'detectada', cronograma: { cierre: cierreDe('2026-12-07') } })
    // El origen no trae fecha: no se le puede avisar, pero se CUENTA.
    await sembrarLicitacion('sin_fecha', { estado: 'en_preparacion', cronograma: { cierre: null } })
    // Ya se descartó con motivo y autor: fuera del conjunto vigilado.
    await sembrarLicitacion('descartada', {
      estado: 'descartada',
      motivo_descarte: 'sin_capacidad_tecnica',
      descartada_por: 'u-karen',
      cronograma: { cierre: cierreDe('2026-12-07') },
    })

    await sembrarUsuario('gg1', 'gerencia_general')
    await sembrarUsuario('adm1', 'admin')
    // A PROPÓSITO: `gerencia_administrativa` sin usuario activo (escenario 6).
    await sembrarUsuario('ga_inactiva', 'gerencia_administrativa', 'inactivo')
    // Ruido que NO debe recibir nada: no son roles destinatarios.
    await sembrarUsuario('sst1', 'sst')
    await sembrarUsuario('karen', 'operacion_comercial')
  }, 120000)

  it('viernes 4: un proceso en DETECTADA que cruza el umbral genera el aviso', async () => {
    hoyEs('2026-12-04')
    await correr()

    const avisos = await avisosDe('catam')
    expect(avisos).toHaveLength(2)                       // gerencia_general + admin
    expect(avisos.map((a) => a.user_id).sort()).toEqual(['adm1', 'gg1'])
    const a = avisos[0]
    expect(a.tipo).toBe(TIPO_AVISO_CIERRE)
    expect(a.nivel).toBe('T3')
    expect(a.dias_habiles_utiles).toBe(3)
    expect(a.leido).toBe(false)
    expect(a.leido_en).toBeNull()
    expect(a.ruta).toBe('/licitaciones/catam')           // la ruta REAL del panel
    expect(a.dia_corrida).toBe('2026-12-04')
    expect(String(a.titulo)).toContain('3 días hábiles')

    const pr = await proyeccionDe('catam')
    expect(pr?.niveles.T3?.ultimo_dia).toBe('2026-12-04')
    expect(pr?.niveles.T3?.veces).toBe(1)
    expect(pr?.cerrado_sin_movimiento).toBe(false)
  })

  it('viernes 4: el FESTIVO corre el umbral un día antes que el conteo lunes–viernes', async () => {
    // Lo que mueve el umbral es el FESTIVO del 8 (Inmaculada): el conteo
    // plano lunes–viernes ve 4 días del 4 al 10 y el aviso NO saldría; el
    // criterio de licitación, que resta el festivo, ve 3 y avisa. La
    // diferencia es exactamente un día — y es el día en que todavía se puede
    // hacer algo.
    //
    // LAS DOS AFIRMACIONES SE CONSERVAN A PROPÓSITO (resolución del merge de
    // #316 contra `main`, 7-dic-2026). La premisa original —que
    // `diasHabilesEntre` ERA el conteo plano y devolvía 4— se venció el
    // 4-dic, cuando esa función pasó a consumir el calendario colombiano (la
    // «deuda pagada» del encabezado de `calendarioColombia`). Dos ramas
    // arreglaron el mismo rojo por caminos distintos: #318 cuenta el plano a
    // mano y #316 afirma que el festivo está en el calendario. No se eligió
    // una: juntas prueban las dos mitades del criterio —la aritmética (4 vs
    // 3) y que el sistema reconoce el 8 de diciembre como festivo—, y
    // quedarse con una sola dejaría la otra mitad sin fijar.
    const lunesAViernes = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']
      .filter((d) => { const w = new Date(`${d}T12:00:00Z`).getUTCDay(); return w >= 1 && w <= 5 }).length
    expect(lunesAViernes).toBe(4)
    expect(festivosEntre('2026-12-04', '2026-12-10')).toContain('2026-12-08')
    expect(diasHabilesEntre('2026-12-04', '2026-12-10')).toBe(3)
    expect((await avisosDe('catam'))[0].dias_habiles_utiles).toBe(3)

    // Y el umbral quedó donde debe: un día más allá todavía no avisa.
    expect(await avisosDe('lejos')).toHaveLength(0)
    expect(await proyeccionDe('lejos')).toBeNull()
  })

  it('viernes 4: un proceso SIN fecha de cierre no avisa, pero queda en un contador declarado', async () => {
    expect(await avisosDe('sin_fecha')).toHaveLength(0)
    const r = await ultimoResumen()
    expect(r.sin_fecha_cierre).toBe(1)
    expect(r.sin_fecha_cierre_ids).toEqual(['sin_fecha'])
    expect(r.vigilados).toBe(5)                          // la descartada no se vigila
    // No es silencio: la frase de la corrida lo nombra.
    expect(r.dia).toBe('2026-12-04')
  })

  it('viernes 4: un rol sin usuario activo NO pierde el aviso — queda registrado y llega a admin', async () => {
    // `manana` está a 1 día hábil → T1, que escala a gerencia_administrativa…
    const avisos = await avisosDe('manana')
    expect(avisos.map((a) => a.user_id).sort()).toEqual(['adm1', 'gg1'])
    expect(avisos.every((a) => a.nivel === 'T1')).toBe(true)

    // …y ese rol no tiene a nadie activo. No se pierde: se declara.
    const pr = await proyeccionDe('manana')
    expect(pr?.destinatarios_faltantes).toContain('gerencia_administrativa')
    expect(pr?.canal_roto).toBe(false)                   // llegó a admin
    expect((await ultimoResumen()).roles_faltantes).toContain('gerencia_administrativa')
  })

  it('viernes 4: un proceso descartado con motivo y autor no entra siquiera a la corrida', async () => {
    expect(await avisosDe('descartada')).toHaveLength(0)
    expect(await proyeccionDe('descartada')).toBeNull()
  })

  it('viernes 4: nadie fuera de los roles destinatarios recibe nada', async () => {
    const todos = (await adb.collection('notificaciones').get()).docs
      .map((d) => (d.data() as { user_id: string }).user_id)
    expect([...new Set(todos)].sort()).toEqual(['adm1', 'gg1'])
  })

  it('el aviso NO lleva ni un dato personal ni un peso: solo identidad del proceso', async () => {
    const a = (await avisosDe('catam'))[0]
    const texto = JSON.stringify(a)
    for (const prohibido of ['3001234567', '1098765432', '@neg.com', 'Persona ']) {
      expect(texto).not.toContain(prohibido)
    }
    for (const campo of ['valor', 'presupuesto', 'economia', 'utilidad', 'margen']) {
      expect(Object.keys(a).join(' ')).not.toContain(campo)
    }
  })

  it('lunes 7: marcar «visto» NO apaga el aviso — vuelve a sonar', async () => {
    // Alguien abre los avisos del viernes y los marca leídos.
    const previos = await avisosDe('manana')
    for (const a of previos) {
      await adb.doc('notificaciones/' + a.id).update({ leido: true, leido_en: Timestamp.now() })
    }

    // Y al día hábil siguiente el plazo sigue vivo: T1 se repite.
    hoyEs('2026-12-07')
    await correr()

    const ahora = await avisosDe('manana')
    const nuevos = ahora.filter((a) => a.dia_corrida === '2026-12-07')
    expect(nuevos).toHaveLength(2)
    expect(nuevos.every((a) => a.leido === false)).toBe(true)
    expect(nuevos.every((a) => a.nivel === 'T1')).toBe(true)
    // Los del viernes siguen leídos: no se resucitó nada, SONÓ DE NUEVO.
    expect(ahora.filter((a) => a.dia_corrida === '2026-12-04').every((a) => a.leido === true)).toBe(true)
    expect((await proyeccionDe('manana'))?.niveles.T1?.veces).toBe(2)
  })

  it('lunes 7: el destinatario se resuelve POR ROL — cambiar la persona del rol cambia a quién llega', async () => {
    // `catam` sigue a T3 ya enviado, así que el cambio se ve en el proceso que
    // sí vuelve a sonar. Antes del cambio, el aviso del lunes fue a gg1.
    const antes = await proyeccionDe('manana')
    expect(antes?.niveles.T1?.destinatarios.sort()).toEqual(['adm1', 'gg1'])

    // Rota la persona del rol. El aviso NO se toca: ni la proyección ni la
    // licitación cambian de mano — lo único que cambia es quién ES hoy
    // gerencia_general.
    await sembrarUsuario('gg1', 'gerencia_general', 'inactivo')
    await sembrarUsuario('gg2', 'gerencia_general')

    hoyEs('2026-12-09')                                  // miércoles (el 8 es festivo)
    await correr()

    const pr = await proyeccionDe('manana')
    // El cierre ya pasó y el proceso sigue en `manifestada`: hoy toca T0.
    expect(pr?.niveles.T0?.destinatarios.sort()).toEqual(['adm1', 'gg2'])
    expect(pr?.niveles.T0?.roles.sort()).toEqual(antes?.niveles.T1?.roles.sort())
    expect(pr?.niveles.T0?.destinatarios).not.toContain('gg1')
    const t0 = (await avisosDe('manana')).filter((a) => a.nivel === 'T0')
    expect(t0.map((a) => a.user_id).sort()).toEqual(['adm1', 'gg2'])
  })

  it('miércoles 9: el cierre pasó sin movimiento y queda contado — la cifra que no existía', async () => {
    const pr = await proyeccionDe('olvidada')
    expect(pr?.cerrado_sin_movimiento).toBe(true)
    expect(pr?.niveles.T0?.ultimo_dia).toBe('2026-12-09')
    const r = await ultimoResumen()
    expect(r.cerrados_sin_movimiento).toBeGreaterThanOrEqual(1)
    expect(r.por_nivel.T0).toBeGreaterThanOrEqual(1)
  })

  it('un movimiento CON NOMBRE sí lo apaga: presentar lo saca del conjunto vigilado', async () => {
    // El proceso se presenta (movimiento con nombre y autor). Desde ese
    // momento no vuelve a sonar aunque el plazo esté vencido.
    await adb.doc('licitaciones/olvidada').update({
      estado: 'presentada',
      actualizado_por: 'u-karen',
      fecha_actualizacion: Timestamp.now(),
    })
    const antes = (await avisosDe('olvidada')).length

    hoyEs('2026-12-10')
    await correr()

    expect((await avisosDe('olvidada')).length).toBe(antes)
    // Y el que NO se movió sigue sonando… nada: T0 es de un disparo.
    expect((await proyeccionDe('olvidada'))?.niveles.T0?.veces).toBe(1)
  })

  it('un día no hábil no envía nada y lo deja dicho', async () => {
    const antes = await cuantasNotificaciones()

    hoyEs('2026-12-25')                                  // Navidad, viernes
    await correr()

    const despues = await cuantasNotificaciones()
    expect(despues).toBe(antes)
    const r = await ultimoResumen()
    expect(r.dia_no_habil).toBe(true)
    expect(r.notificaciones).toBe(0)
  })
})

// ───────────────────────────────────────────────────────────────────────────
describe('cuando NO queda nadie a quien avisar', () => {
  beforeAll(async () => {
    await env.clearFirestore()
    vi.useFakeTimers({ toFake: ['Date'] })
    await sembrarLicitacion('huerfana', {
      estado: 'detectada', cronograma: { cierre: cierreDe('2026-12-10') },
    })
    await sembrarUsuario('gg1', 'gerencia_general', 'inactivo')
    await sembrarUsuario('adm1', 'admin', 'inactivo')
  }, 120000)

  it('el aviso no se pierde en silencio: la corrida lo declara canal_roto', async () => {
    hoyEs('2026-12-04')
    await correr()

    expect(await avisosDe('huerfana')).toHaveLength(0)   // no hay a quién
    const pr = await proyeccionDe('huerfana')
    expect(pr?.canal_roto).toBe(true)
    // T3 pide gerencia_general + admin (gerencia_administrativa entra en T1).
    expect(pr?.destinatarios_faltantes.sort()).toEqual(['admin', 'gerencia_general'])
    const r = await ultimoResumen()
    expect(r.canal_roto).toBe(1)
    expect(r.avisados).toBe(1)                           // intentado y registrado
  })
})

// ───────────────────────────────────────────────────────────────────────────
// LA REGLA de `avisos_licitacion`, probada en el emulador y NO desplegada.
// ───────────────────────────────────────────────────────────────────────────
describe('firestore.rules — avisos_licitacion (escrita, SIN desplegar)', () => {
  beforeAll(async () => {
    vi.useRealTimers()
    await env.clearFirestore()
    for (const [uid, rol] of [
      ['gg', 'gerencia_general'], ['ga', 'gerencia_administrativa'], ['adm', 'admin'],
      ['karen', 'operacion_comercial'], ['sst1', 'sst'], ['tec1', 'tecnico'],
    ]) await adb.doc('users/' + uid).set({ rol, estado: 'activo' })
    await adb.doc(rutaAvisoLicitacion('lic1')).set({
      licitacion_id: 'lic1', niveles: {}, omitidos: {},
      destinatarios_faltantes: [], canal_roto: false, cerrado_sin_movimiento: false,
    })
  }, 120000)

  const como = (uid: string) => env.authenticatedContext(uid).firestore()
  const ref = (uid: string) => doc(como(uid), rutaAvisoLicitacion('lic1'))

  it('los tres roles destinatarios la LEEN', async () => {
    for (const uid of ['gg', 'ga', 'adm']) await assertSucceeds(getDoc(ref(uid)))
  })

  it('quien gestiona licitaciones la lee (el helper ya los contiene)', async () => {
    await assertSucceeds(getDoc(ref('karen')))
  })

  it('quien no gestiona licitaciones NO la lee', async () => {
    for (const uid of ['sst1', 'tec1']) await assertFails(getDoc(ref(uid)))
  })

  it('el anónimo no la lee', async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), rutaAvisoLicitacion('lic1'))))
  })

  it('NADIE la escribe desde el cliente: un solo escritor y es server-side', async () => {
    for (const uid of ['gg', 'ga', 'adm', 'karen']) {
      await assertFails(setDoc(doc(como(uid), rutaAvisoLicitacion('nueva')), { licitacion_id: 'nueva' }))
      await assertFails(updateDoc(ref(uid), { canal_roto: true }))
      await assertFails(deleteDoc(ref(uid)))
    }
  })
})
