import { describe, it, expect } from 'vitest'
import {
  planearAviso, planearAvisoManifestacion, DECLARACION_HORA, proyeccionVacia,
} from '../obligacionCierre'
import type { ProcesoParaAviso, UsuarioParaAviso, ProyeccionAviso } from '../obligacionCierre'
import {
  construirResumenes, idResumen, TIPO_AVISO_RESUMEN,
} from '../resumenDiario'

// Martes 29-dic-2026. Mañana es hábil; el 1-ene es festivo y el 4 es lunes.
const HOY = '2026-12-29'

const usuarios: UsuarioParaAviso[] = [
  { uid: 'gg', rol: 'gerencia_general', estado: 'activo' },
  { uid: 'adm', rol: 'admin', estado: 'activo' },
  { uid: 'gadm', rol: 'gerencia_administrativa', estado: 'activo' },
  { uid: 'com1', rol: 'operacion_comercial', estado: 'activo' },
  { uid: 'com2', rol: 'operacion_comercial', estado: 'activo' },
  { uid: 'dir', rol: 'director_proyectos', estado: 'activo' },
  { uid: 'ido', rol: 'operacion_comercial', estado: 'inactivo' },
]

const proceso = (extra: Partial<ProcesoParaAviso> = {}): ProcesoParaAviso => ({
  id: 'p1', consecutivo: '', numero_proceso: 'SAMC-001', entidad_nombre: 'ALCALDÍA X',
  objeto: 'Mantenimiento de redes', estado: 'detectada', cierre_iso: '2027-01-30',
  creado_en_iso: '2026-12-01', sin_recibir_ofertas: false, manifestacion_iso: null,
  modalidad: 'menor_cuantia', por_confirmar_en_secop: false, asignado_uid: null,
  ...extra,
})

const resumenes = (
  procesos: ProcesoParaAviso[], previas: Record<string, ProyeccionAviso> = {},
) => construirResumenes(procesos.map((p) => ({
  proceso: p,
  cierre: planearAviso(p, previas[p.id] ?? null, HOY),
  manifestacion: planearAvisoManifestacion(p, previas[p.id] ?? null, HOY),
})), usuarios, HOY)

const de = (rs: ReturnType<typeof resumenes>, uid: string) => rs.find((r) => r.user_id === uid)

describe('resumen diario — a quién', () => {
  it('SIN asignar: a todos los comerciales activos y a gerencia', () => {
    const rs = resumenes([proceso({ cierre_iso: '2026-12-31' })])
    expect(rs.map((r) => r.user_id)).toEqual(['adm', 'com1', 'com2', 'gg'])
  })

  it('ASIGNADO: a esa persona y a gerencia, no a los demás comerciales', () => {
    const rs = resumenes([proceso({ cierre_iso: '2026-12-31', asignado_uid: 'com2' })])
    expect(rs.map((r) => r.user_id)).toEqual(['adm', 'com2', 'gg'])
  })

  it('el asignado que no es comercial (proyectos) también lo recibe', () => {
    const rs = resumenes([proceso({ cierre_iso: '2026-12-31', asignado_uid: 'dir' })])
    expect(rs.map((r) => r.user_id)).toEqual(['adm', 'dir', 'gg'])
  })

  it('asignado a alguien inactivo: vuelve a los comerciales, no se pierde', () => {
    const rs = resumenes([proceso({ cierre_iso: '2026-12-31', asignado_uid: 'ido' })])
    expect(rs.map((r) => r.user_id)).toEqual(['adm', 'com1', 'com2', 'gg'])
  })

  it('lo que venció sin movimiento va SOLO a gerencia, aunque esté asignado', () => {
    const rs = resumenes([proceso({ cierre_iso: '2026-12-22', asignado_uid: 'com1' })])
    expect(rs.map((r) => r.user_id)).toEqual(['adm', 'gadm', 'gg'])
    expect(rs[0].items[0].grupo).toBe('vencio')
  })

  it('y no se repite: ya registrado, no vuelve a salir', () => {
    const previa = {
      ...proyeccionVacia('p1'),
      niveles: { T0: { ultimo_dia: '2026-12-23', veces: 1, roles: [], destinatarios: [], notificacion_ids: [] } },
    }
    expect(resumenes([proceso({ cierre_iso: '2026-12-22' })], { p1: previa })).toEqual([])
  })
})

describe('resumen diario — qué dice', () => {
  it('sin nada que contar no hay aviso', () => {
    expect(resumenes([proceso()])).toEqual([])
  })

  it('UNO por persona, con los conteos y lo más urgente primero', () => {
    const rs = resumenes([
      proceso({ id: 'a', numero_proceso: 'A', cierre_iso: '2026-12-30' }),
      proceso({ id: 'b', numero_proceso: 'B', manifestacion_iso: '2026-12-30' }),
      proceso({ id: 'c', numero_proceso: 'C', manifestacion_iso: '2026-12-31' }),
      proceso({ id: 'd', numero_proceso: 'D', cierre_iso: '2027-01-04' }),
    ])
    const r = de(rs, 'com1')!
    expect(rs.filter((x) => x.user_id === 'com1')).toHaveLength(1)
    expect(r.tipo).toBe(TIPO_AVISO_RESUMEN)
    expect(r.titulo).toBe(
      'Hoy: 2 por manifestar, 1 cierra mañana, 1 cierra en 3 días hábiles o menos')
    expect(r.items.map((i) => i.rotulo)).toEqual(['B', 'C', 'A', 'D'])
    expect(r.items[0].ruta).toBe('/licitaciones/b')
  })

  it('el proceso con los dos plazos encima sale UNA vez, por el más urgente', () => {
    const r = de(resumenes([
      proceso({ manifestacion_iso: '2026-12-30', cierre_iso: '2026-12-31' }),
    ]), 'com1')!
    expect(r.items).toHaveLength(1)
    expect(r.items[0].grupo).toBe('manifestar')
    expect(r.items[0].nota).toContain('cierra el 2026-12-31')
  })

  it('CLAVE: declara que la hora de cierre no se conoce', () => {
    expect(de(resumenes([proceso({ cierre_iso: '2026-12-30' })]), 'gg')!.mensaje)
      .toContain(DECLARACION_HORA)
  })

  it('CLAVE: ningún dato personal ni económico, y sin «incumplimiento»', () => {
    const texto = JSON.stringify(resumenes([proceso({ cierre_iso: '2026-12-22' })])).toLowerCase()
    for (const prohibido of ['presupuesto', 'oferta', 'margen', 'utilidad', 'email', '@', 'incumpl']) {
      expect(texto, prohibido).not.toContain(prohibido)
    }
  })

  it('el id es por persona y día, y es un segmento de ruta válido', () => {
    expect(idResumen(HOY, 'uid con/barra')).toBe('resumen__2026-12-29__uid_con_barra')
  })
})
