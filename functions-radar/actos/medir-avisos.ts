/**
 * Corrida completa de los AVISOS DE LA MAÑANA contra el emulador, con volumen
 * real, y la comparación «antes / después» de lo que recibe cada persona.
 *
 * Siembra el emulador con la foto de producción (`foto-produccion.ts`) y corre
 * la función de verdad —`avisarCierreLicitaciones.run()`, no una réplica—. No
 * toca producción. Las personas salen por rol y número, sin nombres.
 *
 *   (en otra terminal)  npx firebase emulators:start --only firestore --project demo-neg
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=neg-sst-app \
 *     node functions-radar/acto.mjs medir-avisos --foto <ruta.json> --dia 2026-01-15
 *
 * `--dia` es el de la COMPARACIÓN (pura, sin emulador). La corrida de verdad
 * usa la fecha de hoy, como en producción. En las dos se borra de la proyección
 * lo anotado ese día en adelante, para medirlo como si aún no hubiera corrido.
 * El emulador se reinicia entre una medición y otra: la siembra no borra.
 * Con `--sin-siembra` corre otra vez sobre lo que dejó la corrida anterior: no
 * puede salir ningún aviso repetido.
 */
import { initializeApp, getApps } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { readFileSync } from 'node:fs'
import { comparar as compararFotos, fotografiar } from './_segunda'
import {
  ESTADOS_VIGILADOS, isoEnBogota, planearAviso, planearAvisoManifestacion,
  resolverDestinatarios, proyectarUsuario, proyeccionVacia,
} from '../../src/utils/sigp/obligacionCierre'
import type { ProcesoParaAviso, ProyeccionAviso } from '../../src/utils/sigp/obligacionCierre'
import { construirResumenes } from '../../src/utils/sigp/resumenDiario'
import { sinRecibirOfertas } from '../../src/utils/sigp/faseSecop'

const TOPE_SEGUNDOS = 540
const TOPE_MIB = 512

const rehidratar = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(rehidratar)
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>
    if (typeof o.__ts === 'number') return Timestamp.fromMillis(o.__ts)
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, rehidratar(x)]))
  }
  return v
}

type Docs = Record<string, Record<string, unknown>>

/** La proyección como estaba antes de la corrida de `dia`. */
const antesDe = (avisos: Docs, dia: string): Docs => Object.fromEntries(
  Object.entries(avisos).map(([id, d]) => [id, {
    ...d,
    niveles: Object.fromEntries(Object.entries(
      (d.niveles ?? {}) as Record<string, { ultimo_dia?: string }>)
      .filter(([, x]) => (x.ultimo_dia ?? '') < dia)),
  }]))

const arg = (nombre: string): string | undefined => {
  const i = process.argv.indexOf(nombre)
  return i === -1 ? undefined : process.argv[i + 1]
}

export async function main(): Promise<void> {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) {
    throw new Error('ABORTA: esto solo corre contra el emulador local (FIRESTORE_EMULATOR_HOST)')
  }
  const foto = arg('--foto')
  if (foto === undefined) throw new Error('falta --foto <ruta.json>')

  if (getApps().length === 0) initializeApp({ projectId: 'neg-sst-app' })
  const db = getFirestore()

  const datos = JSON.parse(readFileSync(foto, 'utf8')) as {
    licitaciones: Docs; configuracion: Docs; avisos: Docs
    usuarios: Record<string, { rol: string; estado: string }>
  }
  const sembrar = async (coleccion: string, docs: Docs) => {
    const ids = Object.keys(docs)
    for (let k = 0; k < ids.length; k += 400) {
      const lote = db.batch()
      for (const id of ids.slice(k, k + 400)) {
        lote.set(db.doc(`${coleccion}/${id}`), rehidratar(docs[id]) as Record<string, unknown>)
      }
      await lote.commit()
    }
    return ids.length
  }
  if (process.argv.includes('--sin-siembra')) {
    console.log('sin siembra: corre sobre lo que quedó')
  } else {
    const n = await sembrar('licitaciones', datos.licitaciones)
    await sembrar('avisos_licitacion', antesDe(datos.avisos, isoEnBogota(new Date())))
    await sembrar('users', datos.usuarios)
    await sembrar('configuracion', datos.configuracion)
    console.log(`sembrado: ${n} licitaciones · ${Object.keys(datos.usuarios).length} usuarios`
      + ` · ${Object.keys(datos.avisos).length} proyecciones`)
  }
  const antes = await fotografiar(db, ['licitaciones', 'notificaciones'])

  let picoRss = 0
  const muestra = setInterval(() => {
    picoRss = Math.max(picoRss, process.memoryUsage().rss)
  }, 100)

  const { avisarCierreLicitaciones } = await import('../src/obligacion')
  const t0 = Date.now()
  let murio: unknown = null
  try {
    await (avisarCierreLicitaciones as unknown as { run: (e: unknown) => Promise<void> })
      .run({ scheduleTime: new Date().toISOString(), jobName: 'medicion' })
  } catch (e) {
    murio = e
  }
  const segundos = (Date.now() - t0) / 1000
  clearInterval(muestra)
  const picoMib = Math.max(picoRss, process.memoryUsage().rss) / 1024 / 1024

  const estado = (await db.doc('configuracion/obligacion_cierre').get()).data() ?? {}
  const escritos = (await db.collection('notificaciones').get()).docs.map((d) => d.data())
  console.log('\n── CORRIDA ──')
  console.log(`  cambios: ${compararFotos(antes, await fotografiar(db, ['licitaciones', 'notificaciones']))}`)
  console.log(`  ${murio === null ? 'TERMINÓ' : `MURIÓ: ${String(murio)}`}`)
  console.log(`  segundos: ${segundos.toFixed(1)} de ${TOPE_SEGUNDOS}`)
  console.log(`  pico RSS: ${picoMib.toFixed(0)} de ${TOPE_MIB} MiB`)
  console.log(`  ${String(estado.ultima_frase ?? 'sin frase')}`)
  const tamanos = escritos.map((d) => JSON.stringify(d).length)
  console.log(`  avisos en la campana: ${escritos.length} · el más grande: ${Math.max(0, ...tamanos)} bytes`)
  const holgada = segundos <= TOPE_SEGUNDOS / 2 && picoMib <= TOPE_MIB / 2
  console.log(`  ${holgada ? 'con margen' : 'SIN la mitad de margen'}`)
  if (murio !== null) process.exitCode = 1

  comparar(datos, arg('--dia') ?? isoEnBogota(new Date()))
}

/** Lo que recibiría cada persona ese día: un aviso por proceso, o el resumen. */
function comparar(
  datos: { licitaciones: Docs; avisos: Docs; usuarios: Record<string, { rol: string; estado: string }> },
  dia: string,
): void {
  const usuarios = Object.entries(datos.usuarios).map(([uid, u]) => proyectarUsuario(uid, u))
  const avisos = antesDe(datos.avisos, dia)
  const fecha = (v: unknown): string | null => {
    const ms = (v as { __ts?: number } | null | undefined)?.__ts
    return typeof ms === 'number' ? isoEnBogota(new Date(ms)) : null
  }
  const txt = (v: unknown) => (typeof v === 'string' ? v : '')
  const procesos = Object.entries(datos.licitaciones)
    .filter(([, l]) => ESTADOS_VIGILADOS.includes(l.estado as never))
    .map(([id, l]) => {
      const c = (l.cronograma ?? {}) as Record<string, unknown>
      const p: ProcesoParaAviso = {
        id, consecutivo: txt(l.consecutivo), numero_proceso: txt(l.numero_proceso),
        entidad_nombre: txt((l.entidad as Record<string, unknown> | undefined)?.nombre),
        objeto: txt(l.objeto), estado: l.estado as ProcesoParaAviso['estado'],
        cierre_iso: fecha(c.cierre), creado_en_iso: fecha(l.creado_en),
        manifestacion_iso: fecha(c.manifestacion), modalidad: txt(l.modalidad),
        sin_recibir_ofertas: sinRecibirOfertas({
          fase_actual: l.fase_actual as string | null | undefined,
          radar: l.radar as { fase: string | null } | null | undefined,
          estado_fuente: l.estado_fuente as string | null | undefined,
          cierre_iso: fecha(c.cierre),
        }, dia) !== null,
        asignado_uid: l.asignacion_registro != null ? txt(l.responsable_uid) || null : null,
        estado_fuente: txt(l.estado_fuente) || null,
      }
      const oculto = l.migrado === true || l.de_prueba === true
      const detenido = l.estado === 'detectada'
        && (l.estado_fuente === 'cancelado' || l.estado_fuente === 'suspendido')
      const previa = avisos[id] === undefined ? null
        : { ...proyeccionVacia(id), ...(avisos[id] as Partial<ProyeccionAviso>) }
      return {
        proceso: p, oculto, detenido,
        cierre: planearAviso(p, previa, dia),
        manifestacion: planearAvisoManifestacion(p, previa, dia),
      }
    })

  const antes = new Map<string, number>()
  for (const x of procesos) {
    for (const plan of [x.cierre, x.manifestacion]) {
      if (!plan.enviar) continue
      for (const uid of resolverDestinatarios(usuarios, plan.roles).uids) {
        antes.set(uid, (antes.get(uid) ?? 0) + 1)
      }
    }
  }
  const despues = construirResumenes(procesos.filter((x) => !x.oculto && !x.detenido), usuarios, dia)

  console.log(`\n── QUÉ RECIBE CADA PERSONA EL ${dia} ──`)
  const contador = new Map<string, number>()
  for (const u of [...usuarios].sort((a, b) => a.rol.localeCompare(b.rol) || a.uid.localeCompare(b.uid))) {
    const suyo = despues.find((r) => r.user_id === u.uid)
    const tenia = antes.get(u.uid) ?? 0
    if (!suyo && tenia === 0) continue
    const k = (contador.get(u.rol) ?? 0) + 1
    contador.set(u.rol, k)
    console.log(`  ${u.rol} ${k}: ANTES ${tenia} avisos · DESPUÉS `
      + (suyo ? `1 («${suyo.titulo}», ${suyo.items.length} en la lista)` : 'ninguno'))
  }
}
