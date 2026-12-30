/**
 * EL RESUMEN DE CADA MAÑANA — un solo aviso por persona, con lo que le toca.
 *
 * Reemplaza los avisos sueltos por proceso: con decenas de procesos en la cola,
 * la campana llegaba a 99+ y nadie leía ninguno.
 *
 * A quién (decidido por Giovanny):
 *  · proceso ASIGNADO → a esa persona y a gerencia;
 *  · SIN asignar → a todos los comerciales y a gerencia;
 *  · el que venció sin que nadie lo moviera → solo a gerencia, una sola vez.
 *
 * PURO: no lee ni escribe. Los niveles y los días hábiles son los de
 * `obligacionCierre.ts`; acá solo se reparte y se redacta.
 */
import {
  DECLARACION_HORA, ROLES_POR_NIVEL, objetoCorto, rotuloProceso, rutaDeLicitacion,
  resolverDestinatarios,
} from './obligacionCierre'
import type {
  NivelAviso, PlanAviso, ProcesoParaAviso, UsuarioParaAviso,
} from './obligacionCierre'
import { TEXTO_PUBLICACION } from './publicacionSecop'
import { sumarDias } from './calendarioColombia'

export const TIPO_AVISO_RESUMEN = 'licitacion_resumen'

/**
 * Los grupos, EN ORDEN DE URGENCIA. Manifestar va antes que cerrar en el mismo
 * día: sin manifestar no hay a qué presentarse.
 */
export const GRUPOS_RESUMEN = [
  'manifestar_hoy', 'cierra_hoy', 'manifestar', 'cierra_manana', 'cierra_pronto', 'vencio',
] as const
export type GrupoResumen = typeof GRUPOS_RESUMEN[number]

export interface ItemResumen {
  licitacion_id: string
  grupo: GrupoResumen
  /** El plazo que lo pone en ese grupo, 'YYYY-MM-DD'. */
  fecha: string
  dias_habiles: number | null
  rotulo: string
  entidad: string
  objeto: string
  ruta: string
  /** Lo que hay que saber además: otro plazo encima, o que SECOP no lo muestra. */
  nota: string
}

export interface AvisoResumen {
  user_id: string
  tipo: typeof TIPO_AVISO_RESUMEN
  titulo: string
  mensaje: string
  leido: false
  leido_en: null
  items: ItemResumen[]
  ruta: string
  dia_corrida: string
}

/** Lo que la corrida sabe de un proceso después de planear sus dos ejes. */
export interface ProcesoPlaneado {
  proceso: ProcesoParaAviso
  cierre: PlanAviso
  manifestacion: PlanAviso
}

/**
 * ¿El plan del cierre entra hoy al resumen?
 *
 * Los niveles vivos (T3, T1) entran todos los días mientras el proceso siga en
 * la ventana: el resumen es la foto de hoy, no la novedad. T0 entra SOLO el día
 * en que se registra, para no repetirlo.
 */
function nivelDeHoy(plan: PlanAviso): NivelAviso | null {
  if (plan.nivel === null) return null
  if (plan.nivel === 'T0') return plan.enviar ? 'T0' : null
  return plan.nivel
}

interface Candidato {
  grupo: GrupoResumen
  nivel: NivelAviso
  fecha: string
  dias: number | null
}

function candidatoCierre(p: ProcesoPlaneado, hoyIso: string): Candidato | null {
  const nivel = nivelDeHoy(p.cierre)
  const fecha = p.proceso.cierre_iso
  if (nivel === null || fecha === null) return null
  if (nivel === 'T0') return { grupo: 'vencio', nivel, fecha, dias: null }
  const dias = p.cierre.utiles
  const grupo: GrupoResumen = fecha === hoyIso ? 'cierra_hoy'
    : fecha === sumarDias(hoyIso, 1) ? 'cierra_manana'
      : 'cierra_pronto'
  return { grupo, nivel, fecha, dias }
}

function candidatoManifestacion(p: ProcesoPlaneado, hoyIso: string): Candidato | null {
  const nivel = p.manifestacion.nivel
  const fecha = p.proceso.manifestacion_iso ?? null
  if (nivel === null || fecha === null) return null
  return {
    grupo: fecha === hoyIso ? 'manifestar_hoy' : 'manifestar',
    nivel, fecha, dias: p.manifestacion.utiles,
  }
}

const orden = (g: GrupoResumen): number => GRUPOS_RESUMEN.indexOf(g)

/** El ítem de un proceso: UNO, por su plazo más urgente. */
function itemDe(p: ProcesoPlaneado, c: Candidato, otro: Candidato | null): ItemResumen {
  const notas: string[] = []
  if (otro !== null && otro.grupo !== 'vencio') {
    notas.push(otro.grupo.startsWith('manifestar')
      ? `Además, manifestar hasta el ${otro.fecha}`
      : `Además, cierra el ${otro.fecha}`)
  }
  if (p.proceso.por_confirmar_en_secop) notas.push(TEXTO_PUBLICACION.nota_aviso.trim())
  return {
    licitacion_id: p.proceso.id,
    grupo: c.grupo,
    fecha: c.fecha,
    dias_habiles: c.dias,
    rotulo: rotuloProceso(p.proceso),
    entidad: p.proceso.entidad_nombre || 'entidad sin nombre',
    objeto: objetoCorto(p.proceso.objeto, 90),
    ruta: rutaDeLicitacion(p.proceso.id),
    nota: notas.join(' · '),
  }
}

/**
 * A quiénes va un proceso en un nivel.
 *
 * Los roles de gerencia son los de siempre para ese nivel. El frente comercial
 * se reemplaza por la persona asignada cuando la hay y sigue activa; si no,
 * van todos los comerciales. T0 no lleva comercial: no cambia.
 */
export function destinatariosDelProceso(
  usuarios: readonly UsuarioParaAviso[], p: ProcesoParaAviso, nivel: NivelAviso,
) {
  const roles = ROLES_POR_NIVEL[nivel]
  const asignado = p.asignado_uid
    ? usuarios.find((u) => u.uid === p.asignado_uid && u.estado === 'activo')
    : undefined
  if (!asignado || !roles.includes('operacion_comercial')) {
    return resolverDestinatarios(usuarios, roles)
  }
  const gerencia = resolverDestinatarios(
    usuarios, roles.filter((r) => r !== 'operacion_comercial'))
  return {
    ...gerencia,
    uids: [...new Set([...gerencia.uids, asignado.uid])].sort(),
    canal_roto: false,
  }
}

const n = (cuantos: number, uno: string, varios: string) =>
  `${cuantos} ${cuantos === 1 ? uno : varios}`

/** «Hoy: 2 por manifestar, 1 cierra mañana, 3 cierran en 3 días hábiles». */
export function tituloResumen(items: readonly ItemResumen[]): string {
  const cuantos = (...g: GrupoResumen[]) => items.filter((i) => g.includes(i.grupo)).length
  const manifestar = cuantos('manifestar_hoy', 'manifestar')
  const hoy = cuantos('cierra_hoy')
  const manana = cuantos('cierra_manana')
  const pronto = cuantos('cierra_pronto')
  const vencio = cuantos('vencio')
  const partes = [
    manifestar > 0 ? `${manifestar} por manifestar` : '',
    hoy > 0 ? n(hoy, 'cierra hoy', 'cierran hoy') : '',
    manana > 0 ? n(manana, 'cierra mañana', 'cierran mañana') : '',
    pronto > 0 ? `${n(pronto, 'cierra', 'cierran')} en 3 días hábiles o menos` : '',
    vencio > 0 ? n(vencio, 'venció sin movimiento', 'vencieron sin movimiento') : '',
  ].filter(Boolean)
  return `Hoy: ${partes.join(', ')}`
}

/**
 * Los resúmenes del día, uno por persona, y a quién quedó cada proceso en cada
 * nivel (para que la corrida lo registre en su proyección).
 *
 * Quien no tiene nada no recibe aviso: no existe el resumen vacío.
 */
export function construirResumenes(
  planeados: readonly ProcesoPlaneado[],
  usuarios: readonly UsuarioParaAviso[],
  hoyIso: string,
): AvisoResumen[] {
  const porPersona = new Map<string, ItemResumen[]>()

  for (const p of planeados) {
    const candidatos = [candidatoManifestacion(p, hoyIso), candidatoCierre(p, hoyIso)]
      .filter((c): c is Candidato => c !== null)
      .sort((a, b) => orden(a.grupo) - orden(b.grupo))
    if (candidatos.length === 0) continue

    // Cada persona ve el plazo más urgente DE LOS QUE LE TOCAN.
    const porUid = new Map<string, Candidato[]>()
    for (const c of candidatos) {
      for (const uid of destinatariosDelProceso(usuarios, p.proceso, c.nivel).uids) {
        porUid.set(uid, [...(porUid.get(uid) ?? []), c])
      }
    }
    for (const [uid, suyos] of porUid) {
      porPersona.set(uid, [...(porPersona.get(uid) ?? []), itemDe(p, suyos[0], suyos[1] ?? null)])
    }
  }

  return [...porPersona.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([uid, sueltos]) => {
    const items = sueltos.sort((a, b) => orden(a.grupo) - orden(b.grupo)
      || a.fecha.localeCompare(b.fecha) || a.rotulo.localeCompare(b.rotulo))
    return {
      user_id: uid,
      tipo: TIPO_AVISO_RESUMEN,
      titulo: tituloResumen(items),
      mensaje: `${n(items.length, 'proceso', 'procesos')}. Toca para ver la lista, `
        + `lo más urgente primero. ${DECLARACION_HORA}`,
      leido: false,
      leido_en: null,
      items,
      ruta: '/licitaciones',
      dia_corrida: hoyIso,
    }
  })
}

/** Uno por persona y día: una segunda corrida del mismo día no lo reescribe. */
export function idResumen(diaIso: string, uid: string): string {
  const limpio = (s: string) => s.replace(/[^A-Za-z0-9_.-]/g, '_')
  return ['resumen', limpio(diaIso), limpio(uid)].join('__')
}
