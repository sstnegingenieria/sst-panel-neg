/**
 * LA OBLIGACIÓN DE CIERRE CERCANO — batería de la capa pura.
 *
 * Cada bloque corresponde a un punto del criterio de verificación del punto 6
 * (`docs/criterios-entrega-licitaciones.md` + §10 del diseño). Los que exigen
 * Firestore (el aviso que no se apaga con «visto» corriendo dos veces, el
 * destinatario que cambia de persona, el rol sin usuario activo) se prueban
 * ADEMÁS contra el emulador en
 * `src/hooks/sigp/__tests__/obligacionCierreEmulador.test.ts`. Acá se fija el
 * CRITERIO; allá se fija que la corrida lo respeta.
 */
import { describe, it, expect } from 'vitest'
import {
  ESTADOS_VIGILADOS, sigueVigilado,
  esDiaHabilLicitacion, festivosEntre, diasHabilesLicitacion, siguienteDiaHabil,
  nivelDeAviso, UMBRAL_T3, UMBRAL_T1, ROLES_POR_NIVEL, ROL_RESPALDO,
  resolverDestinatarios, proyectarUsuario, CAMPOS_USUARIO_LEIDOS,
  DECLARACION_HORA, tituloAviso, mensajeAviso, rutaDeLicitacion, objetoCorto, rotuloProceso,
  planearAviso, proyeccionVacia, proyeccionSiguiente,
  construirAviso, idAviso, TIPO_AVISO_CIERRE,
  resumenVacio, resumenLegibleObligacion, indicadoresLectura, tasaAvisosAbiertos,
  UMBRAL_REVISION_CANAL,
  planearAvisoManifestacion,
} from '../obligacionCierre'
import type {
  ProcesoParaAviso, ProyeccionAviso, UsuarioParaAviso, PlanAviso, Destinatarios,
} from '../obligacionCierre'
import { ESTADOS_LICITACION, esLicitacionActiva } from '../../../types/sigp/licitacion'
import { diasHabilesEntre } from '../ventanaLicitacion'
import { JORNADA, festivosDe } from '../calendarioColombia'

// ── Fixtures ────────────────────────────────────────────────────────────────

const proceso = (extra: Partial<ProcesoParaAviso> = {}): ProcesoParaAviso => ({
  id: 'secop_CO1_REQ_7464030_ab12cd34',
  consecutivo: '',
  numero_proceso: 'CM-001-2026',
  entidad_nombre: 'ALCALDÍA DE CATAM',
  objeto: 'Mantenimiento de redes eléctricas de media tensión en la sede principal',
  estado: 'detectada',
  cierre_iso: '2026-12-10',
  // Nace 25 días antes del cierre: trabajable al nacer. Las pruebas que
  // miden «nació vencida» lo sobrescriben.
  creado_en_iso: '2026-11-15',
  sin_recibir_ofertas: false,
  ...extra,
})

const usuario = (uid: string, rol: string, estado = 'activo'): UsuarioParaAviso =>
  ({ uid, rol, estado })

// ── 1 · Qué se vigila ───────────────────────────────────────────────────────

describe('el conjunto vigilado', () => {
  it('son los CUATRO estados no terminales distintos de presentada', () => {
    expect(ESTADOS_VIGILADOS).toEqual([
      'detectada', 'en_evaluacion', 'en_preparacion', 'manifestada',
    ])
  })

  it('CLAVE: `detectada` está dentro — es el caso CATAM que motivó el punto', () => {
    // El punto se llama «obligación en manifestada», pero CATAM se quedó en
    // `detectada` con la manifestación ya hecha por fuera del panel. Colgar la
    // vigilancia de `manifestada` la rompe justo en el caso que la motivó.
    expect(sigueVigilado('detectada')).toBe(true)
    expect(sigueVigilado('manifestada')).toBe(true)
  })

  it('`presentada` queda fuera: el aviso no tendría nada que pedir', () => {
    expect(sigueVigilado('presentada')).toBe(false)
  })

  it('`descartada` queda fuera: hay una decisión con nombre y motivo', () => {
    expect(sigueVigilado('descartada')).toBe(false)
  })

  it('los cinco terminales duros quedan fuera', () => {
    for (const e of ['adjudicada', 'perdida', 'rechazada', 'revocada', 'desierta'] as const) {
      expect(sigueVigilado(e), e).toBe(false)
    }
  })

  it('se DERIVA del modelo, no es una segunda lista que mantener', () => {
    // Si mañana nace un estado activo nuevo, entra solo. Este test replica la
    // derivación desde la fuente para que una lista escrita a mano caiga.
    const esperado = ESTADOS_LICITACION
      .filter((e) => esLicitacionActiva(e) && e !== 'presentada')
    expect(ESTADOS_VIGILADOS).toEqual(esperado)
  })
})

// ── 2 · Días hábiles con festivos ───────────────────────────────────────────

describe('día hábil para un PLAZO DE LICITACIÓN', () => {
  it('CLAVE: el sábado NO es día hábil, aunque `JORNADA` le dé media jornada', () => {
    // `calendarioColombia` modela el cronograma de obra al estilo SENA, donde
    // el sábado vale 0.5. Para un plazo de licitación no existe: ninguna
    // entidad recibe ofertas el sábado. La obligación usa el CALENDARIO
    // (festivos) y NO el modelo de jornada.
    expect(JORNADA.sabado).toBe(0.5)                         // el modelo ajeno
    expect(esDiaHabilLicitacion('2026-12-05', new Set())).toBe(false)  // sábado
  })

  it('el domingo tampoco', () => {
    expect(esDiaHabilLicitacion('2026-12-06', new Set())).toBe(false)
  })

  it('lunes a viernes sí, salvo festivo', () => {
    expect(esDiaHabilLicitacion('2026-12-04', new Set())).toBe(true)
    expect(esDiaHabilLicitacion('2026-12-08', new Set(['2026-12-08']))).toBe(false)
  })

  it('una fecha inválida no es día hábil (no lanza)', () => {
    expect(esDiaHabilLicitacion('no-es-fecha', new Set())).toBe(false)
    expect(esDiaHabilLicitacion('2026-02-31', new Set())).toBe(false)
  })

  it('los festivos salen CALCULADOS del calendario, no de una tabla', () => {
    const set = festivosEntre('2026-12-01', '2026-12-31')
    expect(set.has('2026-12-08')).toBe(true)   // Inmaculada (fijo, martes)
    expect(set.has('2026-12-25')).toBe(true)   // Navidad (fijo)
    // Y cruza el año cuando el rango lo cruza.
    const dosAnios = festivosEntre('2026-12-20', '2027-01-10')
    expect(dosAnios.has('2027-01-01')).toBe(true)
  })
})

describe('días hábiles útiles [hoy, cierre)', () => {
  it('el día de cierre se EXCLUYE: la hora no está en la fuente', () => {
    // Lectura conservadora: el instante guardado es la medianoche del día de
    // cierre, así que ese día se cuenta como NO disponible. Equivocarse hacia
    // «queda menos tiempo» cuesta un aviso de más; al revés cuesta el proceso.
    // Jueves 2026-12-03 → viernes 2026-12-04: solo el jueves cuenta.
    expect(diasHabilesLicitacion('2026-12-03', '2026-12-04')).toBe(1)
  })

  it('hoy SÍ se incluye (el aviso sale en la mañana)', () => {
    // Lunes 2026-12-14 → miércoles 2026-12-16: lunes y martes.
    expect(diasHabilesLicitacion('2026-12-14', '2026-12-16')).toBe(2)
  })

  it('el cierre el mismo día da 0, y el cierre pasado también', () => {
    expect(diasHabilesLicitacion('2026-12-10', '2026-12-10')).toBe(0)
    expect(diasHabilesLicitacion('2026-12-10', '2026-12-01')).toBe(0)
  })

  it('salta el fin de semana', () => {
    // Viernes 2026-12-11 → lunes 2026-12-14: solo el viernes.
    expect(diasHabilesLicitacion('2026-12-11', '2026-12-14')).toBe(1)
  })

  it('`null` con fechas inválidas, en cualquiera de los dos extremos', () => {
    expect(diasHabilesLicitacion('xx', '2026-12-10')).toBeNull()
    expect(diasHabilesLicitacion('2026-12-10', 'xx')).toBeNull()
  })

  it('EL CASO DEL FESTIVO: el festivo adentro hace que el umbral se cruce', () => {
    // Viernes 2026-12-04, cierre jueves 2026-12-10, con el festivo del
    // 8-dic (Inmaculada Concepción, martes, FIJO — no se traslada) adentro.
    const hoy = '2026-12-04'
    const cierre = '2026-12-10'

    expect(festivosDe(2026).some((f) => f.fecha === '2026-12-08')).toBe(true)

    // La obligación (con festivos, día de cierre excluido): vie 4 · lun 7 ·
    // mar 8 FESTIVO (no cuenta) · mié 9  →  3 días. CRUZA el umbral T3.
    const conFestivos = diasHabilesLicitacion(hoy, cierre)
    expect(conFestivos).toBe(3)
    expect(nivelDeAviso(conFestivos, false, false)).toBe('T3')

    // Y el festivo es lo que lo cruza: la MISMA ventana de seis días de
    // calendario, corrida una semana para dejar el festivo afuera, da cuatro
    // días y NO avisa. La diferencia es exactamente el 8 de diciembre.
    const sinFestivo = diasHabilesLicitacion('2026-12-11', '2026-12-17')
    expect(sinFestivo).toBe(4)
    expect(nivelDeAviso(sinFestivo, false, false)).toBeNull()
    expect((sinFestivo as number) - (conFestivos as number)).toBe(1)
  })

  it('`diasHabilesEntre` ya NO es el conteo pelado: desde #310 también salta festivos', () => {
    // ESTA PRUEBA CAMBIÓ DE PREMISA, y vale decir por qué.
    //
    // Nació afirmando que `diasHabilesEntre` contaba lunes–viernes a secas
    // —sesgo permisivo que su propio módulo tenía DECLARADO como deuda— y que
    // por eso difería de la obligación en un día justo en esta ventana. El PR
    // #310 pagó esa deuda: ahora `diasHabilesEntre` sale de
    // `calendarioColombia.ts` y el sábado tampoco es hábil. Sobre esta ventana
    // los dos conteos coinciden, y eso es lo correcto, no una regresión.
    expect(diasHabilesEntre('2026-12-04', '2026-12-10')).toBe(3)
  })

  it('lo que SIGUE separando los dos conteos es el borde, no el calendario', () => {
    // Y por eso siguen siendo dos funciones. `diasHabilesLicitacion` cuenta
    // [hoy, cierre): incluye hoy porque el aviso sale en la mañana, y excluye
    // el día de cierre porque la hora no está en la fuente.
    // `diasHabilesEntre` cuenta (desde, hasta]: mide el plazo que queda.
    //
    // El caso que lo muestra: un cierre EN FESTIVO. Lunes 7-dic, cierre
    // martes 8-dic (festivo).
    //  · la obligación ve un día útil —hoy, el lunes— y avisa;
    //  · el plazo que queda es cero días hábiles.
    // Las dos cifras son verdaderas; responden preguntas distintas. Unificarlas
    // rompería una de las dos.
    expect(diasHabilesLicitacion('2026-12-07', '2026-12-08')).toBe(1)
    expect(diasHabilesEntre('2026-12-07', '2026-12-08')).toBe(0)
  })
  it('el siguiente día hábil salta sábado, domingo y festivo', () => {
    expect(siguienteDiaHabil('2026-12-04')).toBe('2026-12-07')  // vie → lun
    expect(siguienteDiaHabil('2026-12-07')).toBe('2026-12-09')  // lun → mié (8 festivo)
  })
})

// ── 3 · Los umbrales ────────────────────────────────────────────────────────

describe('los umbrales aprobados el 3-dic-2026', () => {
  it('son 3 y 1 días hábiles', () => {
    expect(UMBRAL_T3).toBe(3)
    expect(UMBRAL_T1).toBe(1)
  })

  it('CLAVE: son `<=`, no `==` — un festivo o una corrida saltada no apagan el aviso', () => {
    // Con `==` el umbral se salta y el aviso NUNCA sale. Con `<=` sale tarde,
    // pero sale.
    expect(nivelDeAviso(4, false, false)).toBeNull()
    expect(nivelDeAviso(3, false, false)).toBe('T3')
    expect(nivelDeAviso(2, false, false)).toBe('T3')   // se saltó el 3: igual avisa
    expect(nivelDeAviso(1, false, false)).toBe('T1')
    expect(nivelDeAviso(0, false, false)).toBe('T1')   // «cierra hoy» lo cubre T1
  })

  it('el cierre vencido es T0, pase lo que pase con el conteo', () => {
    expect(nivelDeAviso(0, true, false)).toBe('T0')
    expect(nivelDeAviso(null, true, false)).toBe('T0')
  })

  it('sin conteo y sin vencimiento no hay nivel', () => {
    expect(nivelDeAviso(null, false, false)).toBeNull()
  })

  it('T3 avisa a gerencia, admin y al comercial; T1 ESCALA a gerencia_administrativa', () => {
    expect(ROLES_POR_NIVEL.T3).toEqual(
      ['gerencia_general', 'admin', 'operacion_comercial'])
    expect(ROLES_POR_NIVEL.T1).toEqual(
      ['gerencia_general', 'admin', 'gerencia_administrativa', 'operacion_comercial'])
  })

  // T0 YA NO ES IGUAL A T1, y la diferencia es el punto entero. T3 y T1 avisan
  // de un plazo: sirven para moverse, y quien se mueve es el comercial. T0 dice
  // «cerró sin movimiento», que es un reproche, y un reproche va a quien
  // supervisa. La guarda de más abajo —la que exige que el comercial NUNCA esté
  // en los destinatarios de un T0— sigue intacta: esto la hace explícita aquí.
  it('T0 es la excepción: el reproche va a gerencia, NUNCA al comercial', () => {
    expect(ROLES_POR_NIVEL.T0).toEqual(
      ['gerencia_general', 'admin', 'gerencia_administrativa'])
    expect(ROLES_POR_NIVEL.T0).not.toContain('operacion_comercial')
    expect(ROLES_POR_NIVEL.T3).toContain('operacion_comercial')
  })

  it('CLAVE: en ningún nivel hay un UID — los destinatarios son ROLES', () => {
    for (const roles of Object.values(ROLES_POR_NIVEL)) {
      for (const r of roles) {
        expect(typeof r).toBe('string')
        // Un uid de Firebase Auth son 28 caracteres alfanuméricos; un rol es
        // una palabra en snake_case. Si alguien cableara un uid, cae acá.
        expect(r).toMatch(/^[a-z_]+$/)
      }
    }
  })
})

// ── 4 · Destinatarios por rol ───────────────────────────────────────────────

describe('resolución de destinatarios POR ROL', () => {
  const equipo = [
    usuario('uid-giovanny', 'gerencia_general'),
    usuario('uid-root', 'admin'),
    usuario('uid-marcela', 'gerencia_administrativa'),
    usuario('uid-karen', 'operacion_comercial'),
  ]

  it('T3 resuelve a las personas de gerencia_general, admin y el comercial', () => {
    const d = resolverDestinatarios(equipo, ROLES_POR_NIVEL.T3)
    expect(d.uids).toEqual(['uid-giovanny', 'uid-karen', 'uid-root'])
    expect(d.roles).toEqual(['gerencia_general', 'admin', 'operacion_comercial'])
    expect(d.faltantes).toEqual([])
    expect(d.canal_roto).toBe(false)
  })

  it('T1 agrega a gerencia_administrativa', () => {
    const d = resolverDestinatarios(equipo, ROLES_POR_NIVEL.T1)
    expect(d.uids).toEqual(['uid-giovanny', 'uid-karen', 'uid-marcela', 'uid-root'])
  })

  it('CLAVE: cambiar la PERSONA del rol cambia el destinatario, sin tocar nada más', () => {
    // La prueba del punto 6: el aviso sigue llegando a quien tenga el rol.
    const antes = resolverDestinatarios(
      [usuario('uid-giovanny', 'gerencia_general'), usuario('uid-root', 'admin')],
      ROLES_POR_NIVEL.T3,
    )
    const despues = resolverDestinatarios(
      // Giovanny sale (inactivo), Lucía entra con el MISMO rol.
      [usuario('uid-giovanny', 'gerencia_general', 'inactivo'),
        usuario('uid-lucia', 'gerencia_general'),
        usuario('uid-root', 'admin')],
      ROLES_POR_NIVEL.T3,
    )
    expect(antes.uids).toContain('uid-giovanny')
    expect(despues.uids).toContain('uid-lucia')
    expect(despues.uids).not.toContain('uid-giovanny')
    // El rol pedido es EL MISMO en los dos casos: nada del aviso cambió.
    expect(despues.roles).toEqual(antes.roles)
  })

  it('solo usuarios `activo`: pendientes e inactivos no reciben', () => {
    const d = resolverDestinatarios([
      usuario('uid-a', 'gerencia_general', 'inactivo'),
      usuario('uid-b', 'gerencia_general', 'pendiente'),
      usuario('uid-c', 'gerencia_general', 'activo'),
      usuario('uid-root', 'admin'),
    ], ROLES_POR_NIVEL.T3)
    expect(d.uids).toEqual(['uid-c', 'uid-root'])
  })

  it('varias personas con el mismo rol: todas reciben', () => {
    const d = resolverDestinatarios([
      usuario('uid-a', 'gerencia_general'),
      usuario('uid-b', 'gerencia_general'),
      usuario('uid-root', 'admin'),
    ], ROLES_POR_NIVEL.T3)
    expect(d.uids).toEqual(['uid-a', 'uid-b', 'uid-root'])
  })

  it('CLAVE: rol SIN usuario activo → el aviso NO se pierde, queda escrito y va a admin', () => {
    // T1 pide gerencia_administrativa y no hay nadie activo con ese rol.
    const d = resolverDestinatarios([
      usuario('uid-giovanny', 'gerencia_general'),
      usuario('uid-root', 'admin'),
      usuario('uid-marcela', 'gerencia_administrativa', 'inactivo'),
    ], ROLES_POR_NIVEL.T1)
    // Este equipo tampoco tiene comercial activo, así que falta él también.
    expect(d.faltantes).toEqual(['gerencia_administrativa', 'operacion_comercial'])
    expect(d.uids).toContain('uid-root')          // le llega a admin
    expect(d.canal_roto).toBe(false)
    // `admin` ya estaba pedido en T1, así que ÉL es el respaldo de hecho.
    expect(d.uso_respaldo).toBe(true)
  })

  it('rol faltante en un nivel que NO pide admin: entra admin como respaldo', () => {
    const d = resolverDestinatarios(
      [usuario('uid-root', 'admin')],
      ['gerencia_general'],          // nivel hipotético sin admin
    )
    expect(d.faltantes).toEqual(['gerencia_general'])
    expect(d.roles).toEqual([ROL_RESPALDO])
    expect(d.uids).toEqual(['uid-root'])
    expect(d.uso_respaldo).toBe(true)
    expect(d.canal_roto).toBe(false)
  })

  it('CANAL ROTO: sin ningún destinatario, se dice — un canal roto tiene que verse roto', () => {
    const d = resolverDestinatarios([
      // `director_proyectos` no es destinatario de ningún nivel. (Antes aquí
      // había un `operacion_comercial`, que desde el 26-dic-2026 SÍ recibe
      // T3 y T1: habría dejado de ser un canal roto y el test habría medido
      // otra cosa sin avisar.)
      usuario('uid-pedro', 'director_proyectos'),        // ningún rol destinatario
      usuario('uid-root', 'admin', 'inactivo'),          // ni respaldo
    ], ROLES_POR_NIVEL.T1)
    expect(d.uids).toEqual([])
    expect(d.canal_roto).toBe(true)
    expect(d.faltantes).toEqual(
      ['gerencia_general', 'admin', 'gerencia_administrativa', 'operacion_comercial'])
  })

  it('la lista vacía de usuarios no lanza', () => {
    const d = resolverDestinatarios([], ROLES_POR_NIVEL.T3)
    expect(d.canal_roto).toBe(true)
  })
})

describe('LO ÚNICO que se lee de `users`', () => {
  it('tres campos: uid, rol y estado', () => {
    expect(CAMPOS_USUARIO_LEIDOS).toEqual(['uid', 'rol', 'estado'])
  })

  it('CLAVE: ningún dato personal sobrevive a la proyección', () => {
    // Un documento real de `users` trae nombre, email, documentos, obras
    // asignadas, celular, cédula… Nada de eso puede llegar al aviso.
    const docReal = {
      rol: 'gerencia_general',
      estado: 'activo',
      nombre: 'Giovanny Montes',
      email: 'giovanny.montes@negingenieria.com',
      celular: '3001234567',
      cedula: '1020304050',
      documentos: { eps: { url: 'x', vence: '2027-01-01' }, arl: { url: 'y' } },
      obras_asignadas: ['pry_1', 'pry_2'],
      contratista_id: 'contratista_004',
      fecha_creacion: 'algo',
    }
    const u = proyectarUsuario('uid-giovanny', docReal)
    expect(Object.keys(u).sort()).toEqual(['estado', 'rol', 'uid'])
    expect(u).toEqual({ uid: 'uid-giovanny', rol: 'gerencia_general', estado: 'activo' })
    // Y explícitamente: nada de lo personal aparece.
    const serializado = JSON.stringify(u)
    for (const fuga of ['Giovanny', 'negingenieria.com', '3001234567', '1020304050', 'pry_1']) {
      expect(serializado, fuga).not.toContain(fuga)
    }
  })

  it('un documento sin rol ni estado proyecta cadenas vacías, no `undefined`', () => {
    expect(proyectarUsuario('uid-x', {})).toEqual({ uid: 'uid-x', rol: '', estado: '' })
    // Y un rol vacío no resuelve a ningún nivel.
    expect(resolverDestinatarios([proyectarUsuario('uid-x', {})], ROLES_POR_NIVEL.T3).uids)
      .toEqual([])
  })

  it('un campo con el tipo equivocado no se cuela', () => {
    const u = proyectarUsuario('uid-x', { rol: 42, estado: null })
    expect(u.rol).toBe('')
    expect(u.estado).toBe('')
  })
})

// ── 5 · El texto del aviso ──────────────────────────────────────────────────

describe('el texto del aviso', () => {
  it('CLAVE: TODO aviso declara que la hora de cierre no se conoce', () => {
    const p = proceso()
    for (const [nivel, utiles] of [['T3', 3], ['T1', 1], ['T1', 0], ['T0', null]] as const) {
      expect(mensajeAviso(nivel, utiles, p), `${nivel}/${utiles}`)
        .toContain(DECLARACION_HORA)
    }
    expect(DECLARACION_HORA).toContain('La hora de cierre no se conoce')
    expect(DECLARACION_HORA).toContain('Confirmar la hora en el portal')
  })

  it('el título dice el plazo y nombra el proceso', () => {
    const p = proceso({ consecutivo: 'LIC-2026-0007' })
    expect(tituloAviso('T3', 3, p)).toBe('⏳ Cierra en 3 días hábiles · LIC-2026-0007')
    expect(tituloAviso('T1', 1, p)).toBe('⏳ Cierra en 1 día hábil · LIC-2026-0007')
    expect(tituloAviso('T1', 0, p)).toBe('⏳ Cierra HOY · LIC-2026-0007')
    expect(tituloAviso('T0', null, p)).toBe('⛔ Cerró sin movimiento · LIC-2026-0007')
  })

  it('sin consecutivo quemado usa el número del proceso', () => {
    expect(rotuloProceso(proceso())).toBe('CM-001-2026')
    expect(rotuloProceso(proceso({ consecutivo: 'LIC-2026-0007' }))).toBe('LIC-2026-0007')
    // Y sin número tampoco queda sin nombre.
    expect(rotuloProceso(proceso({ numero_proceso: '' }))).toBe(proceso().id)
  })

  it('el mensaje trae entidad, objeto, fecha de cierre y ESTADO ACTUAL', () => {
    const m = mensajeAviso('T1', 1, proceso({ estado: 'detectada' }))
    expect(m).toContain('ALCALDÍA DE CATAM')
    expect(m).toContain('Mantenimiento de redes eléctricas')
    expect(m).toContain('2026-12-10')
    expect(m).toContain('Estado actual: detectada')
  })

  it('T0 dice que no se presentó ni se descartó con motivo', () => {
    const m = mensajeAviso('T0', null, proceso({ estado: 'manifestada' }))
    expect(m).toContain('el plazo cerró')
    expect(m).toContain('no se presentó ni se descartó con motivo')
    expect(m).toContain('cierre sin movimiento')
  })

  it('el objeto se recorta sin cortar la declaración', () => {
    const largo = 'x'.repeat(400)
    expect(objetoCorto(largo).length).toBe(120)
    expect(objetoCorto(largo).endsWith('…')).toBe(true)
    expect(objetoCorto('corto')).toBe('corto')
    expect(objetoCorto('  espacios   colapsados ')).toBe('espacios colapsados')
  })

  it('la ruta lleva al proceso en el panel (la ruta REAL de App.tsx)', () => {
    expect(rutaDeLicitacion('lic_1')).toBe('/licitaciones/lic_1')
  })
})

// ── 6 · El plan: qué apaga el aviso y qué no ────────────────────────────────

describe('el plan de la corrida', () => {
  const HOY = '2026-12-04'      // viernes

  it('un proceso en `detectada` que cruza el umbral SÍ genera aviso', () => {
    // El caso CATAM, textual: no está en `manifestada` y aun así se vigila.
    const plan = planearAviso(proceso({ estado: 'detectada' }), null, HOY)
    expect(plan.utiles).toBe(3)
    expect(plan.nivel).toBe('T3')
    expect(plan.enviar).toBe(true)
    expect(plan.roles).toEqual(['gerencia_general', 'admin', 'operacion_comercial'])
  })

  it('lejos del umbral no genera nada, y el motivo se nombra', () => {
    const plan = planearAviso(proceso({ cierre_iso: '2027-01-20' }), null, HOY)
    expect(plan.enviar).toBe(false)
    expect(plan.motivo).toBe('lejos_del_umbral')
    expect(plan.nivel).toBeNull()
  })

  it('PRESENTAR apaga el aviso', () => {
    const plan = planearAviso(proceso({ estado: 'presentada' }), null, HOY)
    expect(plan.enviar).toBe(false)
    expect(plan.motivo).toBe('no_vigilado')
  })

  it('DESCARTAR (con motivo, por invariante 1) apaga el aviso', () => {
    const plan = planearAviso(proceso({ estado: 'descartada' }), null, HOY)
    expect(plan.enviar).toBe(false)
    expect(plan.motivo).toBe('no_vigilado')
  })

  it('CLAVE: T3 sale UNA vez — un segundo día no lo repite', () => {
    const p = proceso()
    const plan1 = planearAviso(p, null, HOY)
    expect(plan1.enviar).toBe(true)
    const proy = proyeccionSiguiente(null, plan1, destVacio(), ['n1'], HOY)
    // Mismo día, otra corrida (la de la tarde): no repite.
    expect(planearAviso(p, proy, HOY).enviar).toBe(false)
    // Y al día hábil siguiente, con el mismo nivel, tampoco.
    const plan2 = planearAviso(p, proy, '2026-12-07')
    expect(plan2.nivel).toBe('T3')
    expect(plan2.enviar).toBe(false)
    expect(plan2.motivo).toBe('ya_enviado')
  })

  it('CLAVE: T1 se repite CADA DÍA HÁBIL — es lo que impide que se apague por inacción', () => {
    const p = proceso({ cierre_iso: '2026-12-10' })
    // Miércoles 9: queda solo el 9 → 1 día útil → T1.
    const plan1 = planearAviso(p, null, '2026-12-09')
    expect(plan1.utiles).toBe(1)
    expect(plan1.nivel).toBe('T1')
    expect(plan1.enviar).toBe(true)

    const proy = proyeccionSiguiente(null, plan1, destVacio(), ['n1'], '2026-12-09')
    // Mismo día otra vez: NO duplica.
    expect(planearAviso(p, proy, '2026-12-09').enviar).toBe(false)
    // Al día siguiente (jueves 10, el día del cierre): vuelve a sonar.
    const plan2 = planearAviso(p, proy, '2026-12-10')
    expect(plan2.utiles).toBe(0)
    expect(plan2.nivel).toBe('T1')
    expect(plan2.enviar).toBe(true)
  })

  it('T0 cuando el cierre ya pasó y el proceso sigue vigilado, UNA vez', () => {
    const p = proceso({ cierre_iso: '2026-12-01' })
    const plan = planearAviso(p, null, HOY)
    expect(plan.vencido).toBe(true)
    expect(plan.nivel).toBe('T0')
    expect(plan.enviar).toBe(true)
    const proy = proyeccionSiguiente(null, plan, destVacio(), ['n1'], HOY)
    expect(proy.cerrado_sin_movimiento).toBe(true)
    expect(planearAviso(p, proy, '2026-12-07').enviar).toBe(false)
  })

  it('el cierre vencido de un proceso YA MOVIDO no escribe T0', () => {
    // Se presentó antes del cierre: no hay no-movimiento que registrar.
    const plan = planearAviso(
      proceso({ cierre_iso: '2026-12-01', estado: 'presentada' }), null, HOY)
    expect(plan.enviar).toBe(false)
    expect(plan.motivo).toBe('no_vigilado')
  })

  // ── 11 · NACIÓ VENCIDA vs SE VENCIÓ ESPERANDO (7-dic-2026) ──────────────────
  //
  // La lección CATAM al revés. T0 dice «cerró sin movimiento», y eso es un
  // reproche: solo tiene sentido cuando HUBO plazo y no se usó. Un proceso que
  // el radar trajo con el cierre ya pasado nunca tuvo plazo, y reclamárselo a
  // gerencia es ruido con forma de incumplimiento.

  it('CLAVE: nació vencido (cierre ya pasado al detectarlo) -> NINGÚN aviso, ni T0', () => {
    const p = proceso({ cierre_iso: '2026-11-20', creado_en_iso: '2026-11-25' })
    const plan = planearAviso(p, null, HOY)
    expect(plan.vencido).toBe(true)      // el plan no miente sobre el estado
    expect(plan.nivel).toBeNull()
    expect(plan.enviar).toBe(false)
    expect(plan.motivo).toBe('nacio_vencida')
    expect(plan.roles).toEqual([])
  })

  it('el mismo día NO es nacer vencido: entró el día que cerraba y sí se pudo trabajar', () => {
    const p = proceso({ cierre_iso: '2026-12-01', creado_en_iso: '2026-12-01' })
    expect(planearAviso(p, null, HOY).nivel).toBe('T0')
  })

  it('CLAVE: trabajable al nacer y vencido SIN decisión -> sí avisa T0', () => {
    // 16 días de plazo desde que entró. Nadie lo presentó ni lo descartó.
    const p = proceso({ cierre_iso: '2026-12-01', creado_en_iso: '2026-11-15' })
    const plan = planearAviso(p, null, HOY)
    expect(plan.nivel).toBe('T0')
    expect(plan.enviar).toBe(true)
  })

  it('y los destinatarios de ese T0 siguen siendo gerencia/admin, NUNCA el área comercial', () => {
    const p = proceso({ cierre_iso: '2026-12-01', creado_en_iso: '2026-11-15' })
    const plan = planearAviso(p, null, HOY)
    expect(plan.roles).toEqual(ROLES_POR_NIVEL.T0)
    expect(plan.roles).not.toContain('operacion_comercial')
    // Y con una persona de ese rol en la base, tampoco le llega.
    const dest = resolverDestinatarios([
      usuario('uid-ger', 'gerencia_general'),
      usuario('uid-adm', 'admin'),
      usuario('uid-gad', 'gerencia_administrativa'),
      usuario('uid-com', 'operacion_comercial'),
    ], plan.roles)
    expect([...dest.uids].sort()).toEqual(['uid-adm', 'uid-gad', 'uid-ger'])
    expect(dest.uids).not.toContain('uid-com')
  })

  it('sin `creado_en_iso` el aviso SALE: la ausencia de dato no prueba que nació vencido', () => {
    const p = proceso({ cierre_iso: '2026-12-01', creado_en_iso: null })
    expect(planearAviso(p, null, HOY).nivel).toBe('T0')
  })

  it('nacer vencido tampoco despierta T1 ni T3 por la puerta de atrás', () => {
    expect(nivelDeAviso(0, true, true)).toBeNull()
    expect(nivelDeAviso(0, false, true)).toBeNull()
    expect(nivelDeAviso(1, false, true)).toBeNull()
    expect(nivelDeAviso(3, false, true)).toBeNull()
  })

  it('CLAVE: un proceso SIN fecha de cierre no genera aviso, y el motivo se nombra', () => {
    const plan = planearAviso(proceso({ cierre_iso: null }), null, HOY)
    expect(plan.enviar).toBe(false)
    expect(plan.motivo).toBe('sin_fecha_cierre')
    expect(plan.utiles).toBeNull()
    expect(plan.nivel).toBeNull()
  })

  it('una fecha de cierre inválida se distingue de la ausencia de fecha', () => {
    const plan = planearAviso(proceso({ cierre_iso: '2026-13-45' }), null, HOY)
    expect(plan.motivo).toBe('fecha_invalida')
  })

  it('el nivel más urgente gana, y el menor queda marcado como SUPERADO (no callado)', () => {
    // Un proceso que aparece ya a 1 día: T3 nunca salió. Mandar los dos el
    // mismo día sería ruido; dejar T3 sin explicación sería silencio.
    const p = proceso({ cierre_iso: '2026-12-07' })   // lunes; hoy viernes 4
    const plan = planearAviso(p, null, HOY)
    expect(plan.utiles).toBe(1)
    expect(plan.nivel).toBe('T1')
    expect(plan.omitir).toEqual(['T3'])

    const proy = proyeccionSiguiente(null, plan, destVacio(), ['n1'], HOY)
    expect(proy.omitidos.T3).toEqual({ motivo: 'superado', superado_por: 'T1', en_dia: HOY })
    expect(proy.niveles.T3).toBeUndefined()
  })

  it('un nivel ya enviado no se marca como superado después', () => {
    const p3 = proceso({ cierre_iso: '2026-12-10' })
    const planT3 = planearAviso(p3, null, HOY)
    const tras3 = proyeccionSiguiente(null, planT3, destVacio(), ['n1'], HOY)
    // Luego llega a T1: T3 ya salió, así que no entra a `omitir`.
    const planT1 = planearAviso(p3, tras3, '2026-12-09')
    expect(planT1.nivel).toBe('T1')
    expect(planT1.omitir).toEqual([])
  })
})

// ── 7 · El documento del aviso ──────────────────────────────────────────────

const destVacio = (): Destinatarios =>
  ({ uids: [], roles: [], faltantes: [], uso_respaldo: false, canal_roto: false })

describe('el documento que se escribe en `notificaciones`', () => {
  const HOY = '2026-12-09'
  const p = proceso({ cierre_iso: '2026-12-10', consecutivo: 'LIC-2026-0007' })
  const plan = planearAviso(p, null, HOY)

  it('reusa los campos que la colección YA tiene', () => {
    const a = construirAviso('uid-giovanny', plan, p, HOY)
    expect(a.user_id).toBe('uid-giovanny')
    expect(a.tipo).toBe(TIPO_AVISO_CIERRE)
    expect(a.tipo).toBe('licitacion_cierre')
    expect(a.leido).toBe(false)
    expect(typeof a.titulo).toBe('string')
    expect(typeof a.mensaje).toBe('string')
  })

  it('agrega lo propio de forma ADITIVA, incluido `leido_en` para medir latencia', () => {
    const a = construirAviso('uid-giovanny', plan, p, HOY)
    expect(a.leido_en).toBeNull()
    expect(a.licitacion_id).toBe(p.id)
    expect(a.nivel).toBe('T1')
    expect(a.dias_habiles_utiles).toBe(1)
    expect(a.ruta).toBe(`/licitaciones/${p.id}`)
    expect(a.dia_corrida).toBe(HOY)
  })

  it('CLAVE: el aviso no lleva NINGÚN dato personal del destinatario ni económico del proceso', () => {
    const a = construirAviso('uid-giovanny', plan, p, HOY)
    const texto = JSON.stringify(a)
    for (const prohibido of ['presupuesto', 'oferta', 'margen', 'utilidad', 'email', '@']) {
      expect(texto.toLowerCase(), prohibido).not.toContain(prohibido)
    }
  })

  it('T0 deja `dias_habiles_utiles` en null: no quedan días que contar', () => {
    const pv = proceso({ cierre_iso: '2026-12-01' })
    const planT0 = planearAviso(pv, null, HOY)
    expect(construirAviso('uid-x', planT0, pv, HOY).dias_habiles_utiles).toBeNull()
  })

  it('el id es DETERMINÍSTICO: un reintento reescribe, no duplica', () => {
    const a = idAviso(p.id, 'T1', HOY, 'uid-giovanny')
    expect(a).toBe(idAviso(p.id, 'T1', HOY, 'uid-giovanny'))
    expect(a).toContain('T1')
    // Distinto por nivel, por día y por destinatario.
    expect(a).not.toBe(idAviso(p.id, 'T3', HOY, 'uid-giovanny'))
    expect(a).not.toBe(idAviso(p.id, 'T1', '2026-12-10', 'uid-giovanny'))
    expect(a).not.toBe(idAviso(p.id, 'T1', HOY, 'uid-otro'))
  })

  it('el id es un segmento de ruta válido aunque los insumos traigan basura', () => {
    const id = idAviso('lic/../otro', 'T1', '2026-12-09', 'uid con espacio')
    expect(id).toMatch(/^[A-Za-z0-9_.-]+$/)
    expect(id).not.toContain('/')
  })
})

// ── 8 · La proyección ───────────────────────────────────────────────────────

describe('la proyección `avisos_licitacion`', () => {
  const HOY = '2026-12-09'
  const p = proceso({ cierre_iso: '2026-12-10' })
  const dest: Destinatarios = {
    uids: ['uid-giovanny', 'uid-root'], roles: ['gerencia_general', 'admin'],
    faltantes: [], uso_respaldo: false, canal_roto: false,
  }

  it('nace vacía y sin cifras inventadas', () => {
    const v = proyeccionVacia('lic_1')
    expect(v.niveles).toEqual({})
    expect(v.cerrado_sin_movimiento).toBe(false)
    expect(v.destinatarios_faltantes).toEqual([])
  })

  it('registra el nivel con su día, sus roles, sus destinatarios y sus avisos', () => {
    const plan = planearAviso(p, null, HOY)
    const proy = proyeccionSiguiente(null, plan, dest, ['n1', 'n2'], HOY)
    expect(proy.niveles.T1).toEqual({
      ultimo_dia: HOY,
      veces: 1,
      roles: ['gerencia_general', 'admin'],
      destinatarios: ['uid-giovanny', 'uid-root'],
      notificacion_ids: ['n1', 'n2'],
    })
  })

  it('T1 ACUMULA `veces` y mueve `ultimo_dia`', () => {
    const plan1 = planearAviso(p, null, HOY)
    const p1 = proyeccionSiguiente(null, plan1, dest, ['n1'], HOY)
    const plan2 = planearAviso(p, p1, '2026-12-10')
    const p2 = proyeccionSiguiente(p1, plan2, dest, ['n2'], '2026-12-10')
    expect(p2.niveles.T1?.veces).toBe(2)
    expect(p2.niveles.T1?.ultimo_dia).toBe('2026-12-10')
    expect(p2.niveles.T1?.notificacion_ids).toEqual(['n2'])
  })

  it('una corrida que NO envía no borra lo que ya estaba escrito', () => {
    const plan1 = planearAviso(p, null, HOY)
    const p1 = proyeccionSiguiente(null, plan1, dest, ['n1'], HOY)
    // Otra corrida el mismo día: no envía.
    const plan2 = planearAviso(p, p1, HOY)
    expect(plan2.enviar).toBe(false)
    const p2 = proyeccionSiguiente(p1, plan2, destVacio(), [], HOY)
    expect(p2.niveles.T1).toEqual(p1.niveles.T1)
  })

  it('`cerrado_sin_movimiento` solo se ENCIENDE: la cifra no se borra', () => {
    const pv = proceso({ cierre_iso: '2026-12-01' })
    const planT0 = planearAviso(pv, null, HOY)
    const conT0 = proyeccionSiguiente(null, planT0, dest, ['n1'], HOY)
    expect(conT0.cerrado_sin_movimiento).toBe(true)
    // Una corrida posterior que no envía la conserva.
    const sig = planearAviso(pv, conT0, '2026-12-10')
    expect(proyeccionSiguiente(conT0, sig, destVacio(), [], '2026-12-10')
      .cerrado_sin_movimiento).toBe(true)
  })

  it('los roles faltantes y el canal roto quedan en la proyección', () => {
    const plan = planearAviso(p, null, HOY)
    const roto: Destinatarios = {
      uids: [], roles: [], faltantes: ['gerencia_general', 'admin', 'gerencia_administrativa'],
      uso_respaldo: false, canal_roto: true,
    }
    const proy = proyeccionSiguiente(null, plan, roto, [], HOY)
    expect(proy.destinatarios_faltantes).toContain('gerencia_general')
    expect(proy.canal_roto).toBe(true)
  })
})

// ── 9 · El resumen: lo que queda por fuera no queda callado ─────────────────

describe('el resumen de la corrida', () => {
  it('un día no hábil NO envía y lo dice', () => {
    const r = { ...resumenVacio('2026-12-08', true), vigilados: 12 }
    const frase = resumenLegibleObligacion(r)
    expect(frase).toContain('NO es día hábil')
    expect(frase).toContain('12 proceso(s) vigilados')
  })

  it('CLAVE: el contador de procesos SIN FECHA DE CIERRE aparece declarado', () => {
    const r = {
      ...resumenVacio('2026-12-04'),
      vigilados: 20, avisados: 2, notificaciones: 4,
      sin_fecha_cierre: 5, sin_fecha_cierre_ids: ['a', 'b', 'c', 'd', 'e'],
      por_nivel: { T3: 2, T1: 0, T0: 0, M3: 0, M1: 0 },
    }
    const frase = resumenLegibleObligacion(r)
    expect(frase).toContain('5 proceso(s) vigilados SIN fecha de cierre')
    expect(frase).toContain('la obligación no los puede avisar')
  })

  it('nombra el cierre sin movimiento, los roles faltantes y el canal roto', () => {
    const r = {
      ...resumenVacio('2026-12-04'),
      vigilados: 3, avisados: 3, notificaciones: 6,
      por_nivel: { T3: 1, T1: 1, T0: 1, M3: 0, M1: 0 },
      cerrados_sin_movimiento: 1,
      roles_faltantes: ['gerencia_administrativa'],
      canal_roto: 1,
      fecha_invalida: 2,
    }
    const frase = resumenLegibleObligacion(r)
    expect(frase).toContain('1 cerrado(s) SIN MOVIMIENTO')
    expect(frase).toContain('gerencia_administrativa')
    expect(frase).toContain('se avisó a admin')
    expect(frase).toContain('sin NINGÚN destinatario')
    expect(frase).toContain('2 con fecha de cierre inválida')
  })

  it('una corrida normal no anuncia lo que no pasó', () => {
    const frase = resumenLegibleObligacion({
      ...resumenVacio('2026-12-04'), vigilados: 8, avisados: 1, notificaciones: 2,
      por_nivel: { T3: 1, T1: 0, T0: 0, M3: 0, M1: 0 },
    })
    expect(frase).not.toContain('SIN fecha')
    expect(frase).not.toContain('SIN MOVIMIENTO')
    expect(frase).not.toContain('⛔')
  })
})

// ── 10 · Los dos indicadores, siempre juntos ─────────────────────────────────

describe('los indicadores de lectura', () => {
  const avisos = [
    { licitacion_id: 'l1', nivel: 'T3', fecha: '2026-12-01T11:00:00.000Z', leido_en: '2026-12-01T13:00:00.000Z' },
    { licitacion_id: 'l1', nivel: 'T1', fecha: '2026-12-03T11:00:00.000Z', leido_en: null },
    { licitacion_id: 'l2', nivel: 'T3', fecha: '2026-12-01T11:00:00.000Z', leido_en: '2026-12-01T15:00:00.000Z' },
    { licitacion_id: 'l3', nivel: 'T3', fecha: '2026-12-02T11:00:00.000Z', leido_en: null },
  ]

  it('los DOS indicadores con su denominador al lado', () => {
    const i = indicadoresLectura(avisos, new Set(['l1']), 5)
    expect(i.enviados).toBe(4)
    expect(i.abiertos).toBe(2)
    expect(i.procesos_avisados).toBe(3)
    expect(i.procesos_con_movimiento).toBe(1)
  })

  it('la mediana de horas hasta la primera apertura', () => {
    // 2 h y 4 h → mediana 3.
    expect(indicadoresLectura(avisos, new Set(), 0).mediana_horas_apertura).toBe(3)
  })

  it('sin aperturas la mediana es `null`, no 0 — «no sé» no es «cero»', () => {
    const i = indicadoresLectura(
      [{ licitacion_id: 'l1', nivel: 'T3', fecha: '2026-12-01T11:00:00.000Z', leido_en: null }],
      new Set(), 0)
    expect(i.mediana_horas_apertura).toBeNull()
    expect(i.abiertos).toBe(0)
  })

  it('CLAVE: los procesos SIN FECHA quedan FUERA de las tasas, contados aparte', () => {
    // No se les pudo avisar, así que no pueden entrar a una tasa de respuesta.
    const i = indicadoresLectura(avisos, new Set(['l1']), 5)
    expect(i.sin_fecha_cierre).toBe(5)
    expect(i.enviados).toBe(4)                 // el denominador NO los incluye
    expect(i.procesos_avisados).toBe(3)
  })

  it('la tasa es `null` sin avisos enviados: no hay con qué juzgar', () => {
    expect(tasaAvisosAbiertos(indicadoresLectura([], new Set(), 0))).toBeNull()
    expect(tasaAvisosAbiertos(indicadoresLectura(avisos, new Set(), 0))).toBe(0.5)
  })

  it('la condición de revisión del canal está fijada en 50 %', () => {
    expect(UMBRAL_REVISION_CANAL).toBe(0.5)
    const i = indicadoresLectura(avisos, new Set(), 0)
    // 50 % no está POR DEBAJO del umbral: la condición es estricta.
    expect((tasaAvisosAbiertos(i) as number) < UMBRAL_REVISION_CANAL).toBe(false)
  })

  it('un `leido_en` anterior al envío no contamina la mediana', () => {
    const i = indicadoresLectura([
      { licitacion_id: 'l1', nivel: 'T3', fecha: '2026-12-03T11:00:00.000Z', leido_en: '2026-12-01T11:00:00.000Z' },
    ], new Set(), 0)
    expect(i.abiertos).toBe(1)
    expect(i.mediana_horas_apertura).toBeNull()
  })
})

// ── Guarda de tipos: el plan nunca envía sin nivel ──────────────────────────

describe('coherencia del plan', () => {
  it('`enviar: true` implica SIEMPRE un nivel y unos roles', () => {
    const casos: PlanAviso[] = [
      planearAviso(proceso({ cierre_iso: '2026-12-10' }), null, '2026-12-04'),  // T3
      planearAviso(proceso({ cierre_iso: '2026-12-07' }), null, '2026-12-04'),  // T1
      planearAviso(proceso({ cierre_iso: '2026-12-01' }), null, '2026-12-04'),  // T0
    ]
    for (const plan of casos) {
      expect(plan.enviar).toBe(true)
      expect(plan.nivel).not.toBeNull()
      expect(plan.roles.length).toBeGreaterThan(0)
    }
  })

  it('`enviar: false` SIEMPRE trae motivo, y nunca roles', () => {
    const casos: ProyeccionAviso[] = []
    void casos
    const noEnvia: PlanAviso[] = [
      planearAviso(proceso({ estado: 'presentada' }), null, '2026-12-04'),
      planearAviso(proceso({ cierre_iso: null }), null, '2026-12-04'),
      planearAviso(proceso({ cierre_iso: 'xx' }), null, '2026-12-04'),
      planearAviso(proceso({ cierre_iso: '2027-06-01' }), null, '2026-12-04'),
    ]
    for (const plan of noEnvia) {
      expect(plan.enviar).toBe(false)
      expect(plan.motivo).not.toBeNull()
      expect(plan.roles).toEqual([])
    }
  })
})

describe('lo que todavía no recibe ofertas no genera avisos de cierre', () => {
  it('ni «quedan 3 días» ni «el plazo cerró»', () => {
    for (const cierre_iso of ['2026-12-30', '2026-12-01']) {
      const plan = planearAviso(
        proceso({ cierre_iso, creado_en_iso: '2026-11-01', sin_recibir_ofertas: true }),
        null, '2026-12-28')
      expect(plan).toMatchObject({ enviar: false, nivel: null, motivo: 'sin_ofertas_aun' })
    }
  })
})

/**
 * El eje de la MANIFESTACIÓN (27-dic-2026). Avisa a 3 y 1 día hábil del plazo
 * para manifestar interés, que en menor cuantía es la fecha que manda: sin
 * manifestar a tiempo no hay a qué presentarse aunque el cierre esté lejos.
 */
describe('avisos de manifestación', () => {
  // 2026-12-28 es lunes; 2026-12-25 fue festivo (Navidad).
  const mc = (extra: Partial<ProcesoParaAviso> = {}) => proceso({
    modalidad: 'menor_cuantia', cierre_iso: '2027-01-30',
    manifestacion_iso: '2026-12-30', ...extra,
  })

  it('no avisa fuera de menor cuantía', () => {
    const plan = planearAvisoManifestacion(
      mc({ modalidad: 'minima_cuantia' }), null, '2026-12-28')
    expect(plan).toMatchObject({ enviar: false, motivo: 'sin_manifestacion' })
  })

  it('se APAGA al manifestar, y al descartar', () => {
    // No hay marca que mantener: el estado lo apaga solo.
    for (const estado of ['manifestada', 'descartada', 'presentada'] as const) {
      expect(planearAvisoManifestacion(mc({ estado }), null, '2026-12-28'))
        .toMatchObject({ enviar: false, motivo: 'sin_manifestacion' })
    }
  })

  it('sin plazo conocido no inventa un aviso', () => {
    expect(planearAvisoManifestacion(mc({ manifestacion_iso: null }), null, '2026-12-28'))
      .toMatchObject({ enviar: false, motivo: 'sin_fecha_manifestacion' })
  })

  it('M3 a tres días hábiles o menos', () => {
    const plan = planearAvisoManifestacion(mc(), null, '2026-12-28')
    expect(plan.nivel).toBe('M3')
    expect(plan.enviar).toBe(true)
    expect(plan.utiles).toBe(diasHabilesLicitacion('2026-12-28', '2026-12-30'))
  })

  it('M1 el último día hábil, y el día del límite todavía avisa', () => {
    expect(planearAvisoManifestacion(
      mc({ manifestacion_iso: '2026-12-29' }), null, '2026-12-28').nivel).toBe('M1')
    // El propio día del límite: queda 0 días hábiles y es el aviso que más
    // importa, porque es el último momento en que manifestar sirve de algo.
    const hoyMismo = planearAvisoManifestacion(
      mc({ manifestacion_iso: '2026-12-28' }), null, '2026-12-28')
    expect(hoyMismo).toMatchObject({ nivel: 'M1', enviar: true, utiles: 0 })
  })

  it('vencida NO manda nada: no existe M0', () => {
    // La bandeja ya lo dice sola —cae en «Se vencieron»— y un aviso de «ya no
    // alcanzaste» no habilita ninguna acción.
    expect(planearAvisoManifestacion(
      mc({ manifestacion_iso: '2026-12-23' }), null, '2026-12-28'))
      .toMatchObject({ enviar: false, nivel: null, motivo: 'manifestacion_vencida' })
  })

  it('lejos del umbral todavía no avisa', () => {
    expect(planearAvisoManifestacion(
      mc({ manifestacion_iso: '2027-01-20' }), null, '2026-12-28'))
      .toMatchObject({ enviar: false, motivo: 'lejos_del_umbral' })
  })

  it('M3 sale una vez; M1 vuelve cada día hábil', () => {
    const p3 = mc()
    const previa = {
      ...proyeccionVacia(p3.id),
      niveles: { M3: { ultimo_dia: '2026-12-28', veces: 1, roles: [], destinatarios: [], notificacion_ids: [] } },
    }
    expect(planearAvisoManifestacion(p3, previa, '2026-12-28'))
      .toMatchObject({ enviar: false, motivo: 'ya_enviado' })

    const p1 = mc({ manifestacion_iso: '2026-12-29' })
    const conM1 = (dia: string) => ({
      ...proyeccionVacia(p1.id),
      niveles: { M1: { ultimo_dia: dia, veces: 1, roles: [], destinatarios: [], notificacion_ids: [] } },
    })
    // Dos corridas el mismo día no duplican…
    expect(planearAvisoManifestacion(p1, conM1('2026-12-28'), '2026-12-28').enviar).toBe(false)
    // …pero al día siguiente vuelve a salir.
    expect(planearAvisoManifestacion(p1, conM1('2026-12-28'), '2026-12-29').enviar).toBe(true)
  })

  it('los destinatarios son los mismos del cierre', () => {
    expect(ROLES_POR_NIVEL.M3).toEqual(ROLES_POR_NIVEL.T3)
    expect(ROLES_POR_NIVEL.M1).toEqual(ROLES_POR_NIVEL.T1)
  })

  it('no estorba al eje del cierre: los niveles no se pisan en la proyección', () => {
    // Un proceso puede estar a un día hábil de manifestar y a tres semanas del
    // cierre: los dos planes se calculan sobre la MISMA proyección sin que uno
    // marque al otro como enviado.
    const p = mc({ manifestacion_iso: '2026-12-29', cierre_iso: '2027-01-30' })
    const previa = {
      ...proyeccionVacia(p.id),
      niveles: { M1: { ultimo_dia: '2026-12-28', veces: 1, roles: [], destinatarios: [], notificacion_ids: [] } },
    }
    expect(planearAviso(p, previa, '2026-12-28').motivo).toBe('lejos_del_umbral')
    expect(planearAvisoManifestacion(p, previa, '2026-12-28').motivo).toBe('ya_enviado')
  })

  it('el texto nombra el plazo correcto y no habla de incumplimiento', () => {
    const p = mc({ manifestacion_iso: '2026-12-30' })
    const titulo = tituloAviso('M3', 2, p)
    const mensaje = mensajeAviso('M3', 2, p)
    expect(titulo).toContain('Manifestar interés')
    expect(mensaje).toContain('2026-12-30')
    expect(mensaje).toContain('manifestar interés')
    for (const prohibido of ['incumpl', 'Incumpl']) {
      expect(titulo + mensaje).not.toContain(prohibido)
    }
    expect(tituloAviso('M1', 0, p)).toContain('HOY es el último día')
  })
})
