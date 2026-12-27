/**
 * CAMBIO A — la asignación del responsable de una licitación.
 *
 * Lo que esta batería protege, por orden de importancia:
 *
 *  1. QUE EL REPARTO REPARTA. Si quien recibe el trabajo se lo puede asignar,
 *     la asignación no reparte nada: registra quién llegó primero. El caso
 *     «comercial se auto-asigna → null» es el corazón del bloque.
 *  2. QUE UN HISTÓRICO NO FINJA DUEÑO. `responsable_uid` trae el uid de quien
 *     corrió la importación en cientos de documentos. Leerlo como responsable
 *     afirmaría un reparto que nunca ocurrió.
 *  3. QUE NO SE ASIGNE A QUIEN NO PUEDE ABRIRLO. Un asignado cuyo rol no ve el
 *     módulo recibe una tarea que al abrirla rebota contra `ProtectedRoute`.
 */
import { describe, it, expect } from 'vitest'
import type { Timestamp } from 'firebase/firestore'
import {
  patchAsignarResponsable, tieneAsignacionFormal, ESTADOS_LICITACION,
  esLicitacionTerminal,
} from '../licitacion'
import type { Licitacion, RegistroAsignacion } from '../licitacion'
import {
  ROLES_ASIGNA_LICITACION, ROLES_VE_LICITACIONES, asignaLicitacionUI,
  esAsignableALicitacion,
} from '../permisos'
import { ROLES_PANEL_WEB } from '../roles'
import {
  ID_TAREA_ASIGNACION, construirTareaAsignacionLicitacion,
} from '../tarea'
import { rutaContexto } from '../../../utils/sigp/tareasUi'
import {
  coincideAsignacion, FILTRO_ASIGNACION_INICIAL, FILTROS_ASIGNACION,
  FILTRO_ASIGNACION_LABEL, TEXTO_ASIGNACION,
} from '../../../utils/sigp/bandejaLicitaciones'
import type { LicitacionConId } from '../../../utils/sigp/bandejaLicitaciones'

const AHORA = { toMillis: () => 1_700_000_000_000, toDate: () => new Date(1_700_000_000_000) } as unknown as Timestamp

const REGISTRO: RegistroAsignacion = { por: 'uid-pedro', por_nombre: 'Pedro', en: AHORA }

/** Lo mínimo que el builder mira. */
type Base = Pick<Licitacion, 'estado' | 'responsable_uid' | 'asignacion_registro'>
const base = (extra: Partial<Base> = {}): Base => ({
  estado: 'detectada',
  responsable_uid: '',
  asignacion_registro: null,
  ...extra,
})

const PEDRO = { uid: 'uid-pedro', rol: 'gerencia_general', nombre: 'Pedro' }
const KAREN = { uid: 'uid-karen', nombre: 'Karen', rol: 'operacion_comercial' }

// ─────────────────────────────────────────────────────────────────────────────
describe('tieneAsignacionFormal — el campo viejo no es una asignación', () => {
  it('sin registro es SIN ASIGNAR, aunque responsable_uid venga lleno', () => {
    // Este es el caso de los históricos importados: el campo trae el uid de
    // quien corrió la migración. Si esto devolviera true, cientos de procesos
    // dirían ser de alguien que nunca los trabajó.
    expect(tieneAsignacionFormal(base({ responsable_uid: 'uid-del-importador' }))).toBe(false)
  })

  it('el documento viejo que ni tiene el campo tampoco está asignado', () => {
    expect(tieneAsignacionFormal({} as Base)).toBe(false)
  })

  it('con registro, sí', () => {
    expect(tieneAsignacionFormal(base({
      responsable_uid: KAREN.uid, asignacion_registro: REGISTRO,
    }))).toBe(true)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
describe('patchAsignarResponsable — quién puede repartir', () => {
  it('gerencia asigna, y el patch trae los cinco campos del acto', () => {
    const p = patchAsignarResponsable(base(), PEDRO, KAREN, AHORA)
    expect(p).not.toBeNull()
    expect(p).toMatchObject({
      responsable_uid: 'uid-karen',
      responsable_nombre: 'Karen',
      actualizado_por: 'uid-pedro',
    })
    expect(p!.asignacion_registro).toEqual({
      por: 'uid-pedro', por_nombre: 'Pedro', en: AHORA,
    })
  })

  it('el registro guarda a QUIEN ASIGNA, no al asignado', () => {
    // Si guardara al asignado sería redundante con `responsable_uid` y la
    // pregunta "¿quién decidió esto?" se quedaría sin respuesta.
    const p = patchAsignarResponsable(base(), PEDRO, KAREN, AHORA)
    expect(p!.asignacion_registro.por).toBe(PEDRO.uid)
    expect(p!.asignacion_registro.por).not.toBe(KAREN.uid)
  })

  it('EL CASO QUE IMPORTA: el comercial NO se auto-asigna', () => {
    const karenActor = { uid: KAREN.uid, rol: 'operacion_comercial', nombre: 'Karen' }
    expect(patchAsignarResponsable(base(), karenActor, KAREN, AHORA)).toBeNull()
  })

  it('tampoco asigna a un tercero: repartir no es suyo', () => {
    const karenActor = { uid: KAREN.uid, rol: 'operacion_comercial', nombre: 'Karen' }
    const otro = { uid: 'uid-otro', nombre: 'Otro', rol: 'operacion_comercial' }
    expect(patchAsignarResponsable(base(), karenActor, otro, AHORA)).toBeNull()
  })

  it('admin sí, que es la escotilla de siempre', () => {
    const root = { uid: 'uid-root', rol: 'admin', nombre: 'Root' }
    expect(patchAsignarResponsable(base(), root, KAREN, AHORA)).not.toBeNull()
  })

  it('los demás roles del módulo tampoco reparten', () => {
    for (const rol of ['gerencia_administrativa', 'director_proyectos']) {
      const actor = { uid: 'uid-x', rol, nombre: 'X' }
      expect(patchAsignarResponsable(base(), actor, KAREN, AHORA), rol).toBeNull()
    }
  })

  it('sin uid no hay con qué firmar el registro', () => {
    expect(patchAsignarResponsable(base(), { ...PEDRO, uid: '   ' }, KAREN, AHORA)).toBeNull()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
describe('patchAsignarResponsable — a quién se puede asignar', () => {
  it('NO se asigna a un rol que no puede abrir el proceso', () => {
    // El síntoma sería una tarea que al hacer clic manda a /sigp/panel.
    for (const rol of ['sst', 'residente_sst', 'auxiliar_proyectos', 'gestion_integral', 'cliente_final']) {
      const quien = { uid: 'uid-z', nombre: 'Z', rol }
      expect(patchAsignarResponsable(base(), PEDRO, quien, AHORA), rol).toBeNull()
    }
  })

  it('sí a cualquiera de los cinco roles del módulo', () => {
    for (const rol of ROLES_VE_LICITACIONES) {
      const quien = { uid: `uid-${rol}`, nombre: rol, rol }
      expect(patchAsignarResponsable(base(), PEDRO, quien, AHORA), rol).not.toBeNull()
    }
  })

  it('«asignar a nadie» no es quitar el responsable', () => {
    expect(patchAsignarResponsable(base(), PEDRO, { ...KAREN, uid: '' }, AHORA)).toBeNull()
    expect(patchAsignarResponsable(base(), PEDRO, { ...KAREN, uid: '  ' }, AHORA)).toBeNull()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
describe('patchAsignarResponsable — sobre qué procesos', () => {
  it('un proceso CERRADO ya no se reparte', () => {
    const terminales = ESTADOS_LICITACION.filter(e => esLicitacionTerminal(e))
    expect(terminales.length).toBeGreaterThan(0)
    for (const estado of terminales) {
      expect(patchAsignarResponsable(base({ estado }), PEDRO, KAREN, AHORA), estado).toBeNull()
    }
  })

  it('una DESCARTADA sí: no es terminal y alguien tiene que mirarla para reabrirla', () => {
    expect(patchAsignarResponsable(base({ estado: 'descartada' }), PEDRO, KAREN, AHORA)).not.toBeNull()
  })

  it('todo estado no terminal admite asignación', () => {
    const vivos = ESTADOS_LICITACION.filter(e => !esLicitacionTerminal(e))
    for (const estado of vivos) {
      expect(patchAsignarResponsable(base({ estado }), PEDRO, KAREN, AHORA), estado).not.toBeNull()
    }
  })
})

// ─────────────────────────────────────────────────────────────────────────────
describe('patchAsignarResponsable — reasignar', () => {
  it('reasignar a OTRA persona es legítimo (alguien se va, se reparte distinto)', () => {
    const l = base({ responsable_uid: KAREN.uid, asignacion_registro: REGISTRO })
    const otro = { uid: 'uid-diego', nombre: 'Diego', rol: 'director_proyectos' }
    const p = patchAsignarResponsable(l, PEDRO, otro, AHORA)
    expect(p).not.toBeNull()
    expect(p!.responsable_uid).toBe('uid-diego')
  })

  it('re-asignar a la MISMA persona ya asignada es un no-op, no un error', () => {
    // Evita un write y un registro nuevo que movería la fecha de la decisión
    // sin que nadie haya decidido nada.
    const l = base({ responsable_uid: KAREN.uid, asignacion_registro: REGISTRO })
    expect(patchAsignarResponsable(l, PEDRO, KAREN, AHORA)).toBeNull()
  })

  it('SUTIL: asignar a quien ya figura en el campo viejo SÍ procede', () => {
    // Un alta manual dejó `responsable_uid` = su creador, sin registro. Que
    // Pedro formalice esa asignación es exactamente el acto que falta, y
    // tratarlo como no-op dejaría el proceso en «Sin asignar» para siempre.
    const l = base({ responsable_uid: KAREN.uid, asignacion_registro: null })
    const p = patchAsignarResponsable(l, PEDRO, KAREN, AHORA)
    expect(p).not.toBeNull()
    expect(p!.asignacion_registro.por).toBe(PEDRO.uid)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
describe('la tarea que avisa al asignado', () => {
  const datos = {
    licitacionId: 'lic_1', referencia: 'LIC-2026-0007',
    objeto: 'Mantenimiento de la subestación', asignado: { uid: KAREN.uid, nombre: 'Karen' },
  }
  const creador = { uid: PEDRO.uid, nombre: 'Pedro' }

  it('queda dirigida al asignado y firmada por quien asignó', () => {
    const t = construirTareaAsignacionLicitacion(datos, creador, AHORA)!
    expect(t.asignada_a).toBe(KAREN.uid)
    expect(t.asignada_por).toBe(PEDRO.uid)
    expect(t.creada_por).toBe(PEDRO.uid)
    expect(t.estado).toBe('pendiente')
    expect(t.activa).toBe(true)
  })

  it('el contexto lleva al proceso', () => {
    const t = construirTareaAsignacionLicitacion(datos, creador, AHORA)!
    expect(t.contexto).toMatchObject({ tipo: 'licitacion', id: 'lic_1' })
    expect(rutaContexto(t.contexto!, 'operacion_comercial')).toBe('/licitaciones/lic_1')
  })

  it('prioridad MEDIA y SIN fecha límite — las dos decisiones, fijadas', () => {
    // Alta pondría toda la cola en rojo y apagaría la señal de lo urgente; una
    // fecha copiada del cronograma sería una segunda verdad que envejece.
    const t = construirTareaAsignacionLicitacion(datos, creador, AHORA)!
    expect(t.prioridad).toBe('media')
    expect(t.fecha_limite).toBeUndefined()
  })

  it('un objeto larguísimo no se lleva la descripción por delante', () => {
    const t = construirTareaAsignacionLicitacion(
      { ...datos, objeto: 'x'.repeat(400) }, creador, AHORA)!
    expect(t.descripcion!.length).toBeLessThan(260)
    expect(t.descripcion).toContain('…')
  })

  it('sin asignado, sin creador o sin proceso no se construye nada', () => {
    expect(construirTareaAsignacionLicitacion({ ...datos, licitacionId: ' ' }, creador, AHORA)).toBeNull()
    expect(construirTareaAsignacionLicitacion({ ...datos, asignado: { uid: '', nombre: 'x' } }, creador, AHORA)).toBeNull()
    expect(construirTareaAsignacionLicitacion(datos, { uid: '', nombre: 'x' }, AHORA)).toBeNull()
  })

  it('el id lleva AL ASIGNADO dentro: dos personas, dos avisos', () => {
    // Con un id por proceso, reasignar exigiría SOBRESCRIBIR el doc de la
    // persona anterior, y eso es un `update` que la regla de tareas acota —
    // el reparto se rompería contra un 403 justo donde más importa.
    expect(ID_TAREA_ASIGNACION('lic_1', 'uid-a')).not.toBe(ID_TAREA_ASIGNACION('lic_1', 'uid-b'))
    expect(ID_TAREA_ASIGNACION('lic_1', 'uid-a')).toBe('asig_lic_1_uid-a')
  })

  it('y es estable: volver a asignar a la misma persona no duplica', () => {
    expect(ID_TAREA_ASIGNACION('lic_1', 'uid-a')).toBe(ID_TAREA_ASIGNACION('lic_1', 'uid-a'))
  })
})

// ─────────────────────────────────────────────────────────────────────────────
describe('la ruta de la tarea', () => {
  const c = { tipo: 'licitacion' as const, id: 'lic_9', label: 'x' }

  it('los cinco roles del módulo llegan al proceso', () => {
    for (const rol of ROLES_VE_LICITACIONES) {
      expect(rutaContexto(c, rol), rol).toBe('/licitaciones/lic_9')
    }
  })

  it('a quien no ve el módulo no se le ofrece un enlace que rebota', () => {
    for (const rol of ['sst', 'residente_sst', 'gestion_integral', undefined]) {
      expect(rutaContexto(c, rol), String(rol)).toBeNull()
    }
  })
})

// ─────────────────────────────────────────────────────────────────────────────
describe('el filtro de la bandeja', () => {
  const l = (extra: Partial<LicitacionConId>): LicitacionConId =>
    ({ id: 'x', responsable_uid: '', asignacion_registro: null, ...extra } as LicitacionConId)

  const mia = l({ responsable_uid: KAREN.uid, asignacion_registro: REGISTRO })
  const ajena = l({ responsable_uid: 'uid-otro', asignacion_registro: REGISTRO })
  const libre = l({})
  const historico = l({ responsable_uid: 'uid-del-importador' })

  it('«Todos» no filtra', () => {
    for (const x of [mia, ajena, libre, historico]) {
      expect(coincideAsignacion(x, 'todos', KAREN.uid)).toBe(true)
    }
  })

  it('«Míos» es solo lo asignado a mí, formalmente', () => {
    expect(coincideAsignacion(mia, 'mios', KAREN.uid)).toBe(true)
    expect(coincideAsignacion(ajena, 'mios', KAREN.uid)).toBe(false)
    expect(coincideAsignacion(libre, 'mios', KAREN.uid)).toBe(false)
  })

  it('un histórico con MI uid no es mío: nadie me lo asignó', () => {
    expect(coincideAsignacion(
      l({ responsable_uid: KAREN.uid }), 'mios', KAREN.uid)).toBe(false)
  })

  it('«Sin asignar» incluye los históricos — ahí es donde deben verse', () => {
    expect(coincideAsignacion(libre, 'sin_asignar', KAREN.uid)).toBe(true)
    expect(coincideAsignacion(historico, 'sin_asignar', KAREN.uid)).toBe(true)
    expect(coincideAsignacion(mia, 'sin_asignar', KAREN.uid)).toBe(false)
  })

  it('sin sesión, «Míos» no es de nadie', () => {
    expect(coincideAsignacion(mia, 'mios', undefined)).toBe(false)
    expect(coincideAsignacion(mia, 'mios', '')).toBe(false)
  })

  it('«Míos» y «Sin asignar» parten el universo sin solaparse', () => {
    for (const x of [mia, ajena, libre, historico]) {
      const m = coincideAsignacion(x, 'mios', KAREN.uid)
      const s = coincideAsignacion(x, 'sin_asignar', KAREN.uid)
      expect(m && s, x.responsable_uid).toBe(false)
    }
  })

  it('todo filtro tiene etiqueta: la bandeja no muestra la constante cruda', () => {
    for (const f of FILTROS_ASIGNACION) expect(FILTRO_ASIGNACION_LABEL[f], f).toBeTruthy()
    expect(Object.keys(FILTRO_ASIGNACION_LABEL).sort()).toEqual([...FILTROS_ASIGNACION].sort())
  })
})

// ─────────────────────────────────────────────────────────────────────────────
describe('con qué filtro abre la bandeja (26-dic: SIEMPRE «Todos»)', () => {
  // ── EL DEFECTO QUE ESTO CORRIGE ───────────────────────────────────────────
  // Antes era `filtroAsignacionInicial(rol, tieneAlgunoAsignado)` y abría en
  // «Míos» para comercial con algo asignado. Leía la asignación como REPARTO.
  // El área no trabaja así: HOY TODOS LOS PROCESOS SON DE KAREN, asignados o
  // no, y asignar significa PRIORIDAD. Abrir en «Míos» le tapaba el resto de
  // su propio trabajo justo al recibir la primera prioridad.
  //
  // Si alguien vuelve a hacer que el filtro inicial dependa del rol o de si ya
  // hay algo asignado, este test se cae — que es para lo que está.
  it('abre en «Todos», sin depender de rol ni de si hay algo asignado', () => {
    expect(FILTRO_ASIGNACION_INICIAL).toBe('todos')
  })

  it('«Míos» y «Sin asignar» siguen existiendo COMO FILTROS', () => {
    expect(FILTROS_ASIGNACION).toContain('mios')
    expect(FILTROS_ASIGNACION).toContain('sin_asignar')
  })

  it('la bandeja dice que asignar es PRIORIDAD, no reparto', () => {
    // El rótulo «Sin asignar» se lee como «nadie lo trabaja», y no es eso.
    expect(TEXTO_ASIGNACION.aclaracion.toLowerCase()).toContain('prioridad')
    expect(TEXTO_ASIGNACION.aclaracion.toLowerCase()).toContain('también')
    expect(TEXTO_ASIGNACION.aclaracion.toLowerCase()).not.toContain('nadie lo trabaja')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
describe('los permisos, y lo que no se puede desincronizar', () => {
  it('quien asigna es un subconjunto estricto de quien ve el módulo', () => {
    for (const rol of ROLES_ASIGNA_LICITACION) {
      expect(ROLES_VE_LICITACIONES, rol).toContain(rol)
    }
    expect(ROLES_ASIGNA_LICITACION.length).toBeLessThan(ROLES_VE_LICITACIONES.length)
  })

  it('asignaLicitacionUI concuerda con su lista', () => {
    for (const rol of ROLES_ASIGNA_LICITACION) expect(asignaLicitacionUI(rol), rol).toBe(true)
    expect(asignaLicitacionUI('operacion_comercial')).toBe(false)
    expect(asignaLicitacionUI(undefined)).toBe(false)
  })

  it('EL BUG QUE ESTO EVITA: no todo el panel web es asignable', () => {
    // `listarAsignables()` de Tareas filtra por ROLES_PANEL_WEB, que incluye
    // roles que no ven licitaciones. Si la UI usara esa lista tal cual,
    // ofrecería asignar a quien no puede abrir lo asignado.
    const delPanelQueNoVen = ROLES_PANEL_WEB.filter(r => !esAsignableALicitacion(r))
    expect(delPanelQueNoVen.length).toBeGreaterThan(0)
    for (const rol of delPanelQueNoVen) {
      expect(ROLES_VE_LICITACIONES, rol).not.toContain(rol)
    }
  })

  it('y los que sí ven, son asignables', () => {
    for (const rol of ROLES_VE_LICITACIONES) {
      expect(esAsignableALicitacion(rol), rol).toBe(true)
    }
  })
})
