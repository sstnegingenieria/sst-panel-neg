// Bandeja de Licitaciones (1.4) — tres secciones con estado en la URL
// (?seccion=, patrón de Tareas.tsx).
//
// La bandeja de Activas es una COLA CON TOPE: `configuracion/licitaciones
// .capacidad_semanal` (default 5). Lo que excede el tope se muestra abajo y
// atenuado — esconderlo daría la impresión de que no existe, y el trabajo que
// no cabe sigue existiendo. Para subir una hay que bajar otra, y el
// intercambio queda escrito en los DOS documentos.
//
// Todo lo que decide se calcula con los helpers PUROS de
// `utils/sigp/bandejaLicitaciones.ts` y `utils/sigp/ventanaLicitacion.ts`.
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Timestamp, doc, writeBatch } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { useAuth } from '../../contexts/AuthContext'
import { toast } from '../../components/shared/Toast'
import Modal from '../../components/shared/Modal'
import SelectField from '../../components/shared/SelectField'
import {
  useLicitaciones, useConfigLicitaciones, useRadarNacieronVencidas, useSaludRadar,
} from '../../hooks/sigp/useLicitaciones'
import {
  gestionaLicitacionesUI, asignaLicitacionUI, esAsignableALicitacion, veVencidosUI,
  veRegistroBuscadorUI,
} from '../../types/sigp/permisos'
import { listarAsignables } from '../../utils/sigp/tareas'
import type { PersonaAsignable } from '../../utils/sigp/tareas'
import { avisarAsignacionLicitacion } from '../../utils/sigp/avisoAsignacion'
import {
  MODALIDAD_LICITACION_LABEL, ESTADO_LICITACION_LABEL,
  MOTIVO_DESCARTE_LABEL, MOTIVOS_DESCARTE,
  ORIGEN_FECHA_LABEL,
  lexicoParticipo, patchAvanzarLicitacion, patchDescartarLicitacion,
  patchCronogramaManual, tieneAsignacionFormal, patchAsignarResponsable,
  patchRegistrarManifestacion, esLicitacionActiva, patchDejarSinFecha,
} from '../../types/sigp/licitacion'
import { avisarLimitacionMipyme, probabilidadSorteo } from '../../utils/sigp/semaforo'
import { avisoPorObjeto } from '../../utils/sigp/filtroObjeto'
import { anioDeHoy } from '../../utils/sigp/secopMapeo'
import type { MotivoDescarte, ProcedenciaRadar } from '../../types/sigp/licitacion'
import { EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO, PIDE_COTIZACION } from '../../utils/sigp/puertaLote'
import { LEIDA_POR_EL_BUSCADOR } from '../../utils/sigp/puertaEscritura'
import ModalDescartar from '../../components/sigp/licitaciones/ModalDescartar'
import ModalAdmitir from '../../components/sigp/licitaciones/ModalAdmitir'
import type { FechasFormulario } from '../../components/sigp/licitaciones/ModalAdmitir'
import {
  SECCIONES_BANDEJA, SECCION_LABEL, SEMAFORO_CHIP,
  seccionDe, ordenarPorCierre, repartirRadar, superaCapacidadNeg, TEXTO_SOBRE_CAPACIDAD,
  avisoAlFilo, huboFaseManifestacion, avisoDeCobertura,
  clasificarManifestacion, TEXTO_MANIFESTACION,
  CITA_FUENTE_RADAR,
  repartirPorCapacidad, coincideBusqueda,
  fueraDeZonaPrincipal, ETIQUETA_FUERA_DE_ZONA, lecturaDeLaFuente,
  contarSecciones, planIntercambioCupo, patchLiberarCupo,
  coincideAsignacion, FILTRO_ASIGNACION_INICIAL,
  FILTROS_ASIGNACION, FILTRO_ASIGNACION_LABEL,
  repartirPorPrioridad, esPrioritarioPara, TEXTO_ASIGNACION,
  repartirVencidas, pideVerificarManifestacion, enRevisionDeGerencia, cierreIsoDe,
  fraseCanceladoEnSecop, conAvisosSinAtender,
  sinOfertasAun,
  fechaEnPalabras, TEXTO_ALCANZABLE, fechaQueGobierna, motivoSigueAbierto, DIAS_SIN_FECHA,
} from '../../utils/sigp/bandejaLicitaciones'
import type {
  LicitacionConId, SeccionBandeja, NoAlcanza, FiltroAsignacion, FilaVencida,
} from '../../utils/sigp/bandejaLicitaciones'
import { esFaseDeObservaciones, pideVerificarSiContinua } from '../../utils/sigp/faseSecop'
import { evaluarVentana, isoLocal, frasesSorteo } from '../../utils/sigp/ventanaLicitacion'
import { fmtMoney } from '../../utils/sigp/formato'
import { diaEnPalabras } from '../../utils/sigp/saludRadar'
import {
  llevaAlIngreso, patchConfirmacionSecop, recienPublicado, situacionEnSecop,
  TEXTO_PUBLICACION,
} from '../../utils/sigp/publicacionSecop'
import type { RespuestaSecop } from '../../utils/sigp/publicacionSecop'
import MarcaPorConfirmar from './MarcaPorConfirmar'
import { isoEnBogota } from '../../utils/sigp/calendarioColombia'

const fFecha = (ts: { toDate?: () => Date } | null | undefined): string => {
  const d = ts?.toDate?.()
  return d ? d.toLocaleDateString('es-CO', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Bogota',
  }) : '—'
}
type Marca = { toDate?: () => Date } | null | undefined
const fFechaHora = (ts: Marca): string => {
  const d = ts?.toDate?.()
  return d ? d.toLocaleString('es-CO', {
    day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota',
  }) : '—'
}
const mismoInstante = (a: Marca, b: Marca): boolean =>
  a?.toDate?.().getTime() === b?.toDate?.().getTime()
/**
 * Las fechas escritas a mano salen de un campo sin hora y se guardan a las
 * 12:00:00: de esas se muestra solo el día, para no afirmar una hora que nadie
 * leyó. Si el dato abierto trae ese mismo instante, la hora sí es real.
 */
const fManifestacion = (ts: Marca, delDatoAbierto: Marca): string => {
  const d = ts?.toDate?.()
  const sinHora = d !== undefined && d.getHours() === 12 && d.getMinutes() === 0
    && d.getSeconds() === 0 && !(delDatoAbierto && mismoInstante(ts, delDatoAbierto))
  return sinHora ? fFecha(ts) : fFechaHora(ts)
}
const isoDe = (ts: { toDate?: () => Date } | null | undefined): string | null => {
  const d = ts?.toDate?.()
  return d ? isoLocal(d) : null
}

export default function Licitaciones() {
  const { user } = useAuth()
  const puedeGestionar = gestionaLicitacionesUI(user?.rol)

  const veVencidos = veVencidosUI(user?.rol)

  const [searchParams, setSearchParams] = useSearchParams()
  // `null` = nadie eligió todavía: se decide cuando cargan los datos.
  const [seccionElegida, setSeccion] = useState<SeccionBandeja | null>(() => {
    const s = searchParams.get('seccion') as SeccionBandeja | null
    // Las dos que NO son pestaña y se alcanzan por enlace.
    if (s === 'vencidas' || s === 'canceladas') return s
    return s !== null && SECCIONES_BANDEJA.includes(s) ? s : null
  })
  const cambiarSeccion = (s: SeccionBandeja) => {
    setSeccion(s)
    const next = new URLSearchParams()
    next.set('seccion', s)
    setSearchParams(next, { replace: true })
  }

  const { licitaciones, cargando, cargada, error, recargar } = useLicitaciones(true)
  const { capacidad, horasUtilesDia, fechaEntrega } = useConfigLicitaciones(true)
  const nacieronVencidas = useRadarNacieronVencidas(true)
  const saludRadar = useSaludRadar(true)

  const [busqueda, setBusqueda] = useState('')
  const [filtroMotivo, setFiltroMotivo] = useState('')

  // ── Cambio A · «Míos / Todos / Sin asignar» ──
  // SIEMPRE abre en «Todos», para todo el mundo. Antes se ajustaba solo cuando
  // los datos cargaban (comercial con algo asignado → «Míos»); eso le tapaba a
  // Karen el resto de su propio trabajo al recibir la primera prioridad. La
  // razón completa vive en `FILTRO_ASIGNACION_INICIAL`; acá queda un
  // `useState` pelado, sin efecto ni ref, que es justamente la simplificación.
  const [filtroAsignacion, setFiltroAsignacion] = useState<FiltroAsignacion>(
    FILTRO_ASIGNACION_INICIAL,
  )

  const hoy = useMemo(() => isoLocal(new Date()), [])
  // Se calcula sobre TODAS las licitaciones, no sobre las filtradas: lo que la
  // cola alcanza a ver no cambia porque alguien escriba en el buscador.
  const cobertura = useMemo(() => avisoDeCobertura(licitaciones, hoy), [licitaciones, hoy])
  const conteos = useMemo(() => contarSecciones(licitaciones, hoy), [licitaciones, hoy])
  const avisosFuente = useMemo(() => conAvisosSinAtender(licitaciones), [licitaciones])

  // Con Activas vacía se abre en Radar, que es donde está el trabajo. Se decide
  // UNA vez: admitir el primero no debe cambiar la pantalla bajo los pies.
  useEffect(() => {
    if (cargada && seccionElegida === null) {
      setSeccion(conteos.activas === 0 ? 'radar' : 'activas')
    }
  }, [cargada, seccionElegida, conteos.activas])
  // Quien no puede ver «Se vencieron» y llega por el enlace cae en el Radar.
  const seccion: SeccionBandeja = seccionElegida === 'vencidas' && !veVencidos
    ? 'radar' : seccionElegida ?? 'activas'

  const vencidas = useMemo(
    () => repartirVencidas(
      licitaciones.filter(l => coincideBusqueda(l, busqueda)), hoy, fechaEntrega),
    [licitaciones, busqueda, hoy, fechaEntrega],
  )
  const [verAnteriores, setVerAnteriores] = useState(false)

  const filtradas = useMemo(
    () => licitaciones.filter(l =>
      seccionDe(l, hoy) === seccion
      && coincideBusqueda(l, busqueda)
      && coincideAsignacion(l, filtroAsignacion, user?.uid)),
    [licitaciones, seccion, busqueda, filtroAsignacion, user?.uid, hoy],
  )

  const reparto = useMemo(
    () => repartirPorCapacidad(seccion === 'activas' ? filtradas : [], capacidad),
    [filtradas, capacidad, seccion],
  )

  const descartadas = useMemo(() => {
    const base = seccion === 'descartadas' ? filtradas : []
    const f = filtroMotivo
      ? base.filter(l => l.motivo_descarte === filtroMotivo)
      : base
    return [...f].sort(ordenarPorCierre)
  }, [filtradas, seccion, filtroMotivo])

  // La cola de entrada del radar. NO pasa por `repartirPorCapacidad`: lo que
  // el radar trajo solo no compite por el cupo de la semana hasta que alguien
  // lo admita, y admitirlo es justamente lo que lo pone a competir.
  //
  // La cola va en TRES grupos (`repartirRadar`, el único criterio de orden de
  // esta sección): sin fecha arriba, vigentes en el medio, VENCIDAS al final.
  // Los de pista secundaria entran a ESTA misma cola desde el 26-dic-2026 (ya
  // lo hacían con el mismo reparto, solo que en una pestaña aparte): misma
  // clase de trabajo, mismo orden, mismas acciones, un solo contador.
  const esColaDeEntrada = seccion === 'radar'
  const radar = useMemo(
    () => repartirRadar(esColaDeEntrada ? filtradas : [], hoy, horasUtilesDia),
    [filtradas, esColaDeEntrada, hoy, horasUtilesDia],
  )
  const hayEnRadar = radar.sinFecha.length + radar.sigueAbierto.length + radar.vigentes.length
    + radar.porVerificar.length + radar.sobreCapacidad.length + radar.noAlcanza.length
  // La sección de «llegaron tarde» también se muestra sin documentos en la
  // cola, cuando la última corrida dejó de crear alguno: la cifra de los que
  // llegan tarde no puede desaparecer porque ya no se creen.
  const vencidasCorrida = nacieronVencidas && nacieronVencidas.procesos > 0
    ? nacieronVencidas : null
  const cerradas = useMemo(
    () => (seccion === 'cerradas' ? [...filtradas].sort(ordenarPorCierre) : []),
    [filtradas, seccion],
  )
  // Lo que la ENTIDAD canceló y nadie de NEG había tomado: salió de la cola y
  // queda consultable. Lo más reciente primero —el interés es "¿qué se cayó
  // esta semana?"—, que es justo al revés del orden por cierre de las demás.
  const canceladas = useMemo(
    () => (seccion === 'canceladas'
      ? [...filtradas].sort((a, b) => (b.estado_fuente_visto_en ?? '')
          .localeCompare(a.estado_fuente_visto_en ?? ''))
      : []),
    [filtradas, seccion],
  )

  // ── Lo asignado a quien mira, ARRIBA (26-dic-2026) ──
  // No cambia qué se ve ni la cuenta de capacidad: cambia el ORDEN dentro de
  // cada lista que ya se pintaba. Por eso se aplica lista por lista —dentro de
  // capacidad, fuera de capacidad, frenadas— y no sobre el conjunto: mover un
  // proceso de bloque falsearía el cupo de la semana, que es un dato, no una
  // preferencia.
  const prioDentro = useMemo(
    () => repartirPorPrioridad(reparto.dentro, user?.uid), [reparto.dentro, user?.uid],
  )
  const prioFuera = useMemo(
    () => repartirPorPrioridad(reparto.fuera, user?.uid), [reparto.fuera, user?.uid],
  )
  const prioFrenadas = useMemo(
    () => repartirPorPrioridad(reparto.frenadas, user?.uid), [reparto.frenadas, user?.uid],
  )

  // ── Intercambio de cupo ──
  const [intercambio, setIntercambio] = useState<LicitacionConId | null>(null)
  const [saleId, setSaleId] = useState('')
  const [motivoInt, setMotivoInt] = useState('')
  const [guardando, setGuardando] = useState(false)

  const abrirIntercambio = (entra: LicitacionConId) => {
    setIntercambio(entra); setSaleId(''); setMotivoInt('')
  }

  const confirmarIntercambio = async () => {
    if (!intercambio || !user?.uid) return
    const sale = reparto.dentro.find(l => l.id === saleId)
    if (!sale) { toast('Elige cuál baja', 'error'); return }
    const plan = planIntercambioCupo(intercambio, sale, { uid: user.uid }, Timestamp.now(), motivoInt)
    if (!plan) { toast('El intercambio no es válido — revisa el motivo', 'error'); return }
    setGuardando(true)
    try {
      const batch = writeBatch(db)
      batch.update(doc(db, 'licitaciones', plan.entra.id), plan.entra.patch)
      batch.update(doc(db, 'licitaciones', plan.sale.id), plan.sale.patch)
      await batch.commit()
      toast(`${intercambio.numero_proceso} entra en capacidad · ${sale.numero_proceso} sale`)
      setIntercambio(null)
      await recargar()
    } catch {
      toast('No se pudo registrar el intercambio', 'error')
    } finally { setGuardando(false) }
  }

  const liberar = async (l: LicitacionConId) => {
    if (!user?.uid) return
    const patch = patchLiberarCupo({ uid: user.uid }, Timestamp.now())
    if (!patch) return
    try {
      const batch = writeBatch(db)
      batch.update(doc(db, 'licitaciones', l.id), patch)
      await batch.commit()
      toast('Cupo liberado — vuelve al orden por fecha de cierre')
      await recargar()
    } catch { toast('No se pudo liberar el cupo', 'error') }
  }

  // ── Triage del radar ──
  // Se decide DESDE LA FILA y no solo desde el detalle: la cola de la primera
  // cosecha son 111 procesos, y obligar a abrir uno por uno para decir "esto
  // no" convierte el radar en trabajo en vez de ahorrarlo. Los dos caminos
  // usan los MISMOS patch builders que el detalle —ahí vive la máquina de
  // estados y el sello del triage—; la bandeja no improvisa writes.
  const [descartando, setDescartando] = useState<LicitacionConId | null>(null)

  /** @returns `true` si la escritura quedó. Lo usa «admitir y asignar»: el
   *  aviso en Tareas solo tiene sentido si el acto ocurrió. */
  const persistirTriage = async (
    l: LicitacionConId, patch: Record<string, unknown> | null, exito: string,
  ): Promise<boolean> => {
    if (!patch) { toast('El movimiento no es válido', 'error'); return false }
    setGuardando(true)
    try {
      const batch = writeBatch(db)
      batch.update(doc(db, 'licitaciones', l.id), patch)
      await batch.commit()
      toast(exito)
      await recargar()
      return true
    } catch {
      toast('No se pudo guardar — reintenta', 'error')
      return false
    } finally { setGuardando(false) }
  }

  // Admitir abre el modal: es el momento en que alguien lee el pliego, y las
  // dos fechas que faltan están ahí y en ningún otro lado.
  const [admitiendo, setAdmitiendo] = useState<LicitacionConId | null>(null)

  // ── A quién se le puede dar prioridad al admitir (26-dic-2026) ──
  // Solo quien reparte carga la lista: para el comercial sería una lectura de
  // `users` que no alimenta nada en pantalla (mismo criterio del detalle).
  const puedeAsignar = asignaLicitacionUI(user?.rol)
  const [asignables, setAsignables] = useState<PersonaAsignable[]>([])
  useEffect(() => {
    if (!puedeAsignar) { setAsignables([]); return }
    listarAsignables()
      .then(ps => setAsignables(ps.filter(p => esAsignableALicitacion(p.rol))))
      .catch(() => setAsignables([]))
  }, [puedeAsignar])

  const confirmarAdmision = async (f: FechasFormulario, asignarA: string) => {
    const l = admitiendo
    if (!l || !user?.uid) return
    const ahora = Timestamp.now()
    const actor = { uid: user.uid }
    // `en_evaluacion` no quema consecutivo: el LIC se gasta al comprometerse
    // con horas de trabajo (`en_preparacion`), no al mirar.
    const avance = patchAvanzarLicitacion(l, 'en_evaluacion', actor, ahora)
    if (!avance) { toast('El movimiento no es válido', 'error'); return }

    const aTs = (iso: string) => iso ? Timestamp.fromDate(new Date(`${iso}T12:00:00`)) : null
    // Las tres claves van SIEMPRE: un campo que la persona vació es una
    // persona diciendo "me equivoqué", y el builder lo distingue de "no lo
    // mencioné" por la presencia de la clave.
    const fechas = patchCronogramaManual(l, {
      manifestacion: aTs(f.manifestacion),
      sorteo: aTs(f.sorteo),
      cierre: aTs(f.cierre),
    }, actor, ahora)

    // ── ADMITIR Y ASIGNAR: UNA SOLA ESCRITURA ──
    // El patch de asignación no toca `historial` (solo `asignacion_registro` y
    // el sello), así que se funde con los otros dos sin pisar la entrada que
    // deja el avance — igual que ya se fundían avance y fechas. Y fundirlos es
    // lo correcto, no una optimización: si fueran dos escrituras, un fallo en
    // la segunda dejaría el proceso admitido y sin la prioridad que quien
    // admitió quiso darle, sin que nada lo dijera.
    const p = asignarA !== '' ? asignables.find(x => x.uid === asignarA) : undefined
    const asignacion = p != null && user.rol != null
      ? patchAsignarResponsable(
        l, { uid: user.uid, rol: user.rol, nombre: user.nombre ?? '' },
        { uid: p.uid, nombre: p.nombre, rol: p.rol }, ahora)
      : null
    if (p != null && asignacion == null) {
      toast('Se admite, pero la asignación no es válida — asígnalo desde la ficha', 'error')
    }

    setAdmitiendo(null)
    const ok = await persistirTriage(
      l,
      { ...avance, ...(fechas ?? {}), ...(asignacion ?? {}) },
      asignacion != null
        ? `${l.numero_proceso} pasa a evaluación · prioritario para ${p?.nombre}`
        : `${l.numero_proceso} pasa a evaluación`,
    )

    // El aviso en Tareas va DESPUÉS y es best-effort: el acto ya ocurrió.
    if (ok && asignacion != null && p != null) {
      const avisado = await avisarAsignacionLicitacion({
        licitacionId: l.id,
        referencia: l.consecutivo !== '' ? l.consecutivo : l.numero_proceso,
        objeto: l.objeto,
        asignado: { uid: p.uid, nombre: p.nombre },
        actor: { uid: user.uid, nombre: user.nombre ?? '' },
        // Al admitir del radar no hay asignación formal previa que anular: el
        // `responsable_uid` que trae es el de quien lo creó o el de la corrida.
        anterior: null,
        ahora,
      })
      if (!avisado) toast('Quedó asignado, pero el aviso de Tareas no se pudo crear', 'error')
    }
  }

  // La fecha de manifestación se escribe desde la misma fila. Si ya pasó, el
  // proceso sale del Radar: por eso se confirma antes, que un año mal tecleado
  // lo escondería.
  const registrarManifestacion = async (l: LicitacionConId, iso: string) => {
    if (!user?.uid) return
    const cierre = cierreIsoDe(l)
    // Con fecha provisional la manifestación puede quedar después de ella.
    if (cierre !== null && iso > cierre && sinOfertasAun(l, hoy) === null) {
      toast('La manifestación no puede ser posterior al cierre', 'error')
      return
    }
    if (iso < hoy && !window.confirm(
      'Esa fecha ya pasó: el proceso saldrá del Radar. ¿Guardar?')) return
    const limite = Timestamp.fromDate(new Date(`${iso}T12:00:00`))
    await persistirTriage(
      l,
      patchRegistrarManifestacion(l, { uid: user.uid }, Timestamp.now(), limite),
      `${l.numero_proceso} · fecha de manifestación registrada`,
    )
  }

  // Quién y cuándo quedan en el documento; la marca se quita o la fila baja.
  const responderSecop = async (l: LicitacionConId, r: RespuestaSecop) => {
    if (!user?.uid) return
    await persistirTriage(
      l,
      // El día se toma al clic: una pestaña de ayer contaría desde ayer.
      patchConfirmacionSecop(
        r, { uid: user.uid, nombre: user.nombre }, Timestamp.now(),
        isoEnBogota(new Date()), l.id_secop),
      r === 'publicado'
        ? `${l.numero_proceso} · confirmado como publicado`
        : `${l.numero_proceso} · pasa a «Próximos»; se vuelve a preguntar`,
    )
  }

  const filaVencida = (v: FilaVencida) => (
    <div key={v.l.id}>
      <p className="text-[11px] text-gray-500 mb-0.5">
        {v.por === 'cierre' ? 'Cerró' : 'La manifestación venció'} el {fechaEnPalabras(v.fecha)}
        {enRevisionDeGerencia(v.l, hoy) ? ` · ${TEXTO_MANIFESTACION.seccion_revision}` : ''}
      </p>
      <Fila l={v.l} hoy={hoy} horasUtilesDia={horasUtilesDia}
        puedeGestionar={puedeGestionar} uidQueMira={user?.uid} atenuada />
    </div>
  )
  const totalVencidas = vencidas.llegaron.length + vencidas.esperando.length

  const descartar = async (motivo: MotivoDescarte, nota: string) => {
    const l = descartando
    if (!l || !user?.uid) return
    setDescartando(null)
    await persistirTriage(
      l,
      patchDescartarLicitacion(l, { uid: user.uid }, Timestamp.now(), motivo, nota),
      `${l.numero_proceso} descartado · ${MOTIVO_DESCARTE_LABEL[motivo]}`,
    )
  }

  const dejarSinFecha = async (l: LicitacionConId) => {
    if (!user?.uid) return
    await persistirTriage(
      l,
      patchDejarSinFecha(l, { uid: user.uid }, Timestamp.now()),
      `${l.numero_proceso} se queda ${DIAS_SIN_FECHA} días hábiles más`,
    )
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-gray-900">Licitaciones</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Procesos de contratación pública seguidos por NEG.
          </p>
          {/* SIEMPRE a la vista, pase lo que pase: es la línea que contesta
              «¿esto está al día?». Sale de `ultima_corrida`, que solo se
              escribe cuando la corrida llegó al final — una que se murió a
              mitad no la mueve. */}
          <p className="text-xs text-gray-400 mt-0.5">
            {saludRadar === null
              ? 'Última corrida completa: —'
              : saludRadar.ultima_completa === null
                ? 'Última corrida completa: sin registro'
                : `Última corrida completa: ${diaEnPalabras(saludRadar.ultima_completa)}`}
          </p>
        </div>
        {puedeGestionar && (
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {(!EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO || veRegistroBuscadorUI(user?.rol)) && (
            <Link
              to="/licitaciones/puerta"
              className="px-4 py-2 rounded-lg border border-brand-600 text-brand-700 hover:bg-brand-50 text-sm font-semibold"
            >
              {EL_RADAR_QUE_ADOPTA_ESTA_DESPLEGADO
                ? 'Registro del buscador' : 'Procesos nuevos del buscador'}
            </Link>
          )}
          <Link
            to="/licitaciones/nueva"
            className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
          >
            + Registrar proceso
          </Link>
          </div>
        )}
      </header>

      {/* ── 86 · LA CORRIDA NO SE MUERE EN SILENCIO ──
          Va ARRIBA de las pills y fuera de toda pestaña a propósito: el
          28-dic-2026 la corrida de las 6:30 murió en el refresco y el Radar
          siguió mostrándose normal durante horas. Lo único que había para
          notarlo era una fecha en un documento que nadie abre.

          Dos líneas, siempre:
           · en rojo, solo si la última corrida no terminó, y DÓNDE murió;
           · en gris, siempre, cuándo fue la última corrida COMPLETA — que es
             la que de verdad dice si el Radar está al día. */}
      {saludRadar?.incompleta != null && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-sm text-red-800">
          <p className="font-semibold">
            La última corrida del radar no terminó:
            {' '}{diaEnPalabras(saludRadar.incompleta.iniciada_en)}, en el tramo
            {' '}«{saludRadar.incompleta.que_hacia}».
          </p>
          <p className="text-xs mt-1 text-red-700">
            Lo que alcanzó a escribir quedó escrito y la marca NO avanzó, así que la
            próxima corrida vuelve por la misma ventana. Mientras tanto, el Radar
            puede estar mostrando menos de lo que hay.
          </p>
        </div>
      )}
      {saludRadar != null
        && (saludRadar.tramos_fallidos.length > 0 || saludRadar.saltados.length > 0) && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-sm text-amber-900">
          <p className="font-semibold">La última corrida quedó incompleta.</p>
          {saludRadar.tramos_fallidos.length > 0 && (
            <p className="text-xs mt-1">
              Tramos que fallaron: {saludRadar.tramos_fallidos.join(', ')}.
            </p>
          )}
          {saludRadar.saltados.length > 0 && (
            <p className="text-xs mt-1">
              Procesos que no se pudieron escribir ({saludRadar.saltados.length}):
              {' '}{saludRadar.saltados.slice(0, 8).join(' · ')}
              {saludRadar.saltados.length > 8 ? ' …' : ''}
            </p>
          )}
        </div>
      )}

      {/* ── Pills de sección ── */}
      <div className="flex flex-wrap items-center gap-2">
        {SECCIONES_BANDEJA.map(s => (
          <button
            key={s}
            onClick={() => cambiarSeccion(s)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium border transition ${
              seccion === s
                ? 'bg-brand-600 border-brand-600 text-white'
                : 'bg-white border-gray-300 text-gray-600 hover:border-brand-600'
            }`}
          >
            {SECCION_LABEL[s]}
            <span className={`ml-1.5 ${seccion === s ? 'text-white/80' : 'text-gray-400'}`}>
              {conteos[s]}
            </span>
          </button>
        ))}
        <input
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          placeholder="Buscar por número, objeto o entidad…"
          className="ml-auto w-full sm:w-72 px-3 py-1.5 border border-gray-300 rounded-lg text-sm
                     focus:outline-none focus:ring-2 focus:ring-brand-600/30 focus:border-brand-600"
        />
      </div>

      {/* ── Cambio A · filtro por asignación ──
          Alcance OPERATIVO, no frontera de confidencialidad: los cinco roles
          del módulo siguen pudiendo LEER todo (`coincideAsignacion` lo
          explica). Sirve para trabajar sobre lo propio, no para ocultar. */}
      <div className={seccion === 'vencidas' || seccion === 'canceladas'
        ? 'hidden' : 'flex flex-wrap items-center gap-2'}>
        <span className="text-sm text-gray-600">Asignación:</span>
        {FILTROS_ASIGNACION.map(f => {
          const n = licitaciones.filter(
            l => seccionDe(l, hoy) === seccion && coincideAsignacion(l, f, user?.uid),
          ).length
          return (
            <button
              key={f}
              onClick={() => setFiltroAsignacion(f)}
              className={`px-2.5 py-1 rounded-full text-xs border ${
                filtroAsignacion === f
                  ? 'bg-gray-800 border-gray-800 text-white'
                  : 'bg-white border-gray-300 text-gray-600'
              }`}
            >
              {FILTRO_ASIGNACION_LABEL[f]} <span className="opacity-60">{n}</span>
            </button>
          )
        })}
        {/* Los rótulos son cortos y ya se aprendieron; solos mienten por
            omisión. La aclaración va UNA vez, acá, y no repetida por fila. */}
        <p className="w-full text-xs text-gray-500">{TEXTO_ASIGNACION.aclaracion}</p>
      </div>

      {/* ═══════ LO QUE LA FUENTE CAMBIÓ Y ALGUIEN TIENE QUE VER ═══════
          Va ARRIBA DE TODO y en todas las secciones, no dentro de una pestaña:
          son hechos sobre procesos que YA son de alguien —la entidad canceló,
          el cierre se movió por adenda— y el panel no los resuelve solo. Sin
          filtrar por asignación: así lo ve el responsable Y gerencia. Se
          silencia uno por uno desde el detalle, con nombre y fecha. */}
      {avisosFuente.length > 0 && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 space-y-1">
          <p className="text-sm font-semibold text-red-800">
            {avisosFuente.length === 1
              ? 'Un proceso cambió en SECOP'
              : `${avisosFuente.length} procesos cambiaron en SECOP`}
            {' '}y nadie lo ha dado por visto
          </p>
          {avisosFuente.slice(0, 6).map(({ licitacion: l, avisos }) => (
            <p key={l.id} className="text-xs text-red-700">
              <Link to={`/licitaciones/${l.id}`} className="font-medium underline hover:no-underline">
                {l.numero_proceso}
              </Link>
              {' — '}{avisos.map(a => a.texto).join(' · ')}
            </p>
          ))}
          {avisosFuente.length > 6 && (
            <p className="text-xs text-red-700">
              y {avisosFuente.length - 6} más. Están en sus procesos, con el
              aviso adentro.
            </p>
          )}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
      )}
      {(cargando || !cargada) && <p className="text-sm text-gray-500">Cargando…</p>}

      {/* ══════════════════ ACTIVAS ══════════════════ */}
      {seccion === 'activas' && seccionElegida !== null && !cargando && (
        <div className="space-y-6">
          <section className="space-y-2">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-gray-800">
                En capacidad de la semana
                <span className="ml-2 font-normal text-gray-500">
                  {reparto.dentro.length} de {reparto.capacidad}
                </span>
              </h2>
              {reparto.dentro.length > reparto.capacidad && (
                <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                  Por encima del tope: hay {reparto.dentro.length - reparto.capacidad} fijada(s) a mano
                </span>
              )}
            </div>
            {prioDentro.prioritarios.length > 0 && (
              <p className="text-xs text-brand-800 bg-brand-50 border border-brand-200 rounded px-2.5 py-1.5">
                <strong>{TEXTO_ASIGNACION.grupo_prioritarios}</strong> — van de primeras,
                la de cierre más próximo arriba. Debajo sigue el resto de tu trabajo.
              </p>
            )}
            {reparto.dentro.length === 0
              ? <Vacio texto="Nada en capacidad esta semana." />
              : [...prioDentro.prioritarios, ...prioDentro.resto].map(l => (
                  <Fila
                    key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia} enCapacidad
                    puedeGestionar={puedeGestionar} uidQueMira={user?.uid}
                    onLiberar={l.capacidad_manual ? () => liberar(l) : undefined}
                  />
                ))}
          </section>

          {reparto.fuera.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-gray-500">
                Fuera de capacidad
                <span className="ml-2 font-normal text-gray-400">{reparto.fuera.length}</span>
              </h2>
              <p className="text-xs text-gray-500">
                Siguen vivas. Para trabajar una hay que sacar otra de la capacidad —
                el intercambio queda registrado en los dos procesos.
              </p>
              {[...prioFuera.prioritarios, ...prioFuera.resto].map(l => (
                <Fila
                  key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia} atenuada
                  puedeGestionar={puedeGestionar} uidQueMira={user?.uid}
                  onSubir={puedeGestionar ? () => abrirIntercambio(l) : undefined}
                  onLiberar={l.capacidad_manual ? () => liberar(l) : undefined}
                />
              ))}
            </section>
          )}

          {reparto.frenadas.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-gray-500">
                Frenadas por el semáforo
                <span className="ml-2 font-normal text-gray-400">{reparto.frenadas.length}</span>
              </h2>
              <p className="text-xs text-gray-500">
                En rojo. No ocupan cupo — se abren para leer por qué, y desde ahí
                se puede decidir trabajarlas de todos modos.
              </p>
              {[...prioFrenadas.prioritarios, ...prioFrenadas.resto].map(l => (
                <Fila key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia} atenuada
                  puedeGestionar={puedeGestionar} uidQueMira={user?.uid} />
              ))}
            </section>
          )}
        </div>
      )}

      {/* La pestaña «Del registro anterior» se retiró el 26-dic-2026: lo
          anterior al panel no sale en ninguna pestaña (ver `seccionDe`). Los
          372 documentos siguen en la base, intactos y con su marca; tendrán su
          propio lugar como histórico consultable. */}

      {/* ══════════════════ DESCARTADAS ══════════════════ */}
      {seccion === 'descartadas' && !cargando && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-gray-600">Motivo:</span>
            <button
              onClick={() => setFiltroMotivo('')}
              className={`px-2.5 py-1 rounded-full text-xs border ${
                filtroMotivo === '' ? 'bg-gray-800 border-gray-800 text-white' : 'bg-white border-gray-300 text-gray-600'
              }`}
            >Todos</button>
            {MOTIVOS_DESCARTE.map(m => {
              const n = licitaciones.filter(l => seccionDe(l, hoy) === 'descartadas' && l.motivo_descarte === m).length
              if (n === 0) return null
              return (
                <button
                  key={m}
                  onClick={() => setFiltroMotivo(filtroMotivo === m ? '' : m)}
                  className={`px-2.5 py-1 rounded-full text-xs border ${
                    filtroMotivo === m ? 'bg-gray-800 border-gray-800 text-white' : 'bg-white border-gray-300 text-gray-600'
                  }`}
                >{MOTIVO_DESCARTE_LABEL[m]} <span className="opacity-60">{n}</span></button>
              )
            })}
          </div>
          {descartadas.length === 0
            ? <Vacio texto="Sin descartadas con ese filtro." />
            : descartadas.map(l => <Fila key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia} puedeGestionar={puedeGestionar} uidQueMira={user?.uid} />)}
        </div>
      )}

      {/* ══════════════════ RADAR ══════════════════ */}
      {esColaDeEntrada && !cargando && (
        <div className="space-y-2">
          <p className="text-xs text-gray-500">
            Lo que el radar trajo y todavía no es de nadie. No compite por el cupo
            de la semana: admitir uno es justamente lo que lo pone a competir.
          </p>
          {/* LA CITA DE FUENTE — obligación, no cortesía (directriz 2, que dice
              «inmediatamente»). Va en el ENCABEZADO de la sección y no por fila:
              cada fila ya muestra su procedencia, y una cita repetida 60 veces
              deja de leerse en una semana. Lo que se cita es de dónde salieron
              TODAS estas filas, que es una propiedad de la sección, no del
              renglón. Queda arriba y fuera de cualquier condicional de datos:
              con el radar vacío la fuente igual se declara. */}
          <p className="text-[11px] text-gray-500">{CITA_FUENTE_RADAR}</p>
          {/* Hasta dónde llegan los datos abiertos, DERIVADO de la publicación
              más reciente que hay en la cola. En gris siempre —verlo todos los
              días es lo que hace notar el día que deja de avanzar— y en ámbar
              cuando se quedó atrás, con qué hacer al respecto. */}
          {cobertura !== null && (
            <p className={'text-xs rounded px-2.5 py-1.5 border '
              + (cobertura.atraso === null
                ? 'text-gray-600 bg-gray-50 border-gray-200'
                : 'text-amber-800 bg-amber-50 border-amber-200')}>
              {cobertura.texto}
              {cobertura.atraso !== null && <>. <strong>{cobertura.atraso}</strong></>}
            </p>
          )}
          {radar.sinFecha.length > 0 && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
              {/* La frase queda impersonal después del conteo: con la redacción
                  en plural, el caso de UNO sonaba a error de la propia bandeja. */}
              <strong>{radar.sinFecha.length}</strong>{' '}
              {radar.sinFecha.length === 1 ? 'proceso va arriba' : 'procesos van arriba'}: el origen
              no trae ninguna fecha. Sin reloj que marque urgencia, el orden por cierre manda
              al fondo de la cola justo lo que entró por un barrido autorizado y no por la
              corrida de todos los días.
            </p>
          )}

          {veVencidos && (
            <p className="text-xs">
              <button onClick={() => cambiarSeccion('vencidas')}
                className="text-brand-700 font-medium hover:underline">
                Se vencieron: {totalVencidas} desde la entrega
                {' '}· {vencidas.anteriores.length} anteriores →
              </button>
            </p>
          )}

          {/* Lo que la entidad canceló. NO es pestaña —no hay nada que hacer
              con ello— pero sí es consultable: la pregunta "¿y este proceso
              que estaba acá?" tiene que tener respuesta. Lo ve todo el que
              trabaja la bandeja, no solo gerencia: el que iba a estudiarlo es
              el primero que necesita saber que se cayó. */}
          {conteos.canceladas > 0 && (
            <p className="text-xs">
              <button onClick={() => cambiarSeccion('canceladas')}
                className="text-gray-600 font-medium hover:underline">
                Cancelados en SECOP: {conteos.canceladas} →
              </button>
            </p>
          )}

          {hayEnRadar === 0 && <Vacio texto="No hay procesos vigentes sin revisar." />}

          {[...radar.sinFecha, ...radar.vigentes].map(l => (
            <Fila
              key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia}
              puedeGestionar={puedeGestionar} uidQueMira={user?.uid} enRadar
              onConfirmarSecop={puedeGestionar ? r => responderSecop(l, r) : undefined}
              onAdmitir={puedeGestionar ? () => setAdmitiendo(l) : undefined}
              onDescartar={puedeGestionar ? () => setDescartando(l) : undefined}
              onManifestacion={puedeGestionar ? iso => registrarManifestacion(l, iso) : undefined}
              ocupado={guardando}
            />
          ))}

          {/* ── Sin fecha de cierre: nada se esconde solo, alguien decide ── */}
          {radar.sigueAbierto.length > 0 && (
            <section className="space-y-2 pt-4">
              <h2 className="text-sm font-semibold text-gray-700">
                Sin fecha: ¿sigue abierto?
                <span className="ml-2 font-normal text-gray-400">{radar.sigueAbierto.length}</span>
              </h2>
              <p className="text-xs text-gray-500">
                No tienen fecha de cierre. Míralos en SECOP: descarta los que ya cerraron o
                déjalos {DIAS_SIN_FECHA} días hábiles más.
              </p>
              {radar.sigueAbierto.map(l => (
                <Fila
                  key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia}
                  puedeGestionar={puedeGestionar} uidQueMira={user?.uid} enRadar
                  motivoSinFecha={motivoSigueAbierto(l, hoy)}
                  onDejarSinFecha={puedeGestionar ? () => dejarSinFecha(l) : undefined}
                  onConfirmarSecop={puedeGestionar ? r => responderSecop(l, r) : undefined}
                  onAdmitir={puedeGestionar ? () => setAdmitiendo(l) : undefined}
                  onDescartar={puedeGestionar ? () => setDescartando(l) : undefined}
                  onManifestacion={puedeGestionar ? iso => registrarManifestacion(l, iso) : undefined}
                  ocupado={guardando}
                />
              ))}
            </section>
          )}

          {/* ── Por verificar: lo que el radar no puede decidir solo ── */}
          {radar.porVerificar.length > 0 && (
            <section className="space-y-2 pt-4">
              <h2 className="text-sm font-semibold text-gray-700">
                Por verificar
                <span className="ml-2 font-normal text-gray-400">{radar.porVerificar.length}</span>
              </h2>
              <p className="text-xs text-gray-500">
                No se pudo decidir solos si son de NEG: el código es de otra cosa, o el objeto es
                dudoso (vivienda, aguas lluvias, compra con instalación o mantenimiento). Los del
                buscador dicen en cada fila la duda. Lee el alcance y admite o descarta.
              </p>
              {radar.porVerificar.map(l => (
                <Fila
                  key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia}
                  puedeGestionar={puedeGestionar} uidQueMira={user?.uid} enRadar
                  onConfirmarSecop={puedeGestionar ? r => responderSecop(l, r) : undefined}
                  onAdmitir={puedeGestionar ? () => setAdmitiendo(l) : undefined}
                  onDescartar={puedeGestionar ? () => setDescartando(l) : undefined}
                  onManifestacion={puedeGestionar ? iso => registrarManifestacion(l, iso) : undefined}
                  ocupado={guardando}
                />
              ))}
            </section>
          )}

          {/* ── Por encima de la capacidad de NEG ── */}
          {radar.sobreCapacidad.length > 0 && (
            <section className="space-y-2 pt-4">
              <h2 className="text-sm font-semibold text-gray-500">
                Requieren consorcio
                <span className="ml-2 font-normal text-gray-400">{radar.sobreCapacidad.length}</span>
              </h2>
              <p className="text-xs text-gray-500">
                El presupuesto supera el capital de trabajo de NEG ($1.088 millones). Van
                aparte para no tapar lo que NEG puede sola.
              </p>
              {radar.sobreCapacidad.map(l => (
                <Fila
                  key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia}
                  puedeGestionar={puedeGestionar} uidQueMira={user?.uid} enRadar
                  onConfirmarSecop={puedeGestionar ? r => responderSecop(l, r) : undefined}
                  onAdmitir={puedeGestionar ? () => setAdmitiendo(l) : undefined}
                  onDescartar={puedeGestionar ? () => setDescartando(l) : undefined}
                  onManifestacion={puedeGestionar ? iso => registrarManifestacion(l, iso) : undefined}
                  ocupado={guardando}
                />
              ))}
            </section>
          )}

          {/* ── Plazo apretado ── */}
          {radar.noAlcanza.length > 0 && (
            <section className="space-y-2 pt-4">
              <h2 className="text-sm font-semibold text-gray-500">
                Plazo apretado
                <span className="ml-2 font-normal text-gray-400">{radar.noAlcanza.length}</span>
              </h2>
              <p className="text-xs text-gray-500">
                Todavía no han cerrado, pero el plazo no alcanza para armar la propuesta.
                Cada fila dice cuántos días hábiles quedan y cuántos hacen falta. Salen
                del Radar solos el día después del cierre; si ya se sabe que no van,
                se descartan con <strong>«Cierra antes de poder armarlo»</strong>.
              </p>
              {radar.noAlcanza.map(({ l, porque }) => (
                <Fila
                  key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia}
                  puedeGestionar={puedeGestionar} uidQueMira={user?.uid} enRadar
                  atenuada noAlcanza={porque}
                  onConfirmarSecop={puedeGestionar ? r => responderSecop(l, r) : undefined}
                  onDescartar={puedeGestionar ? () => setDescartando(l) : undefined}
                  onManifestacion={puedeGestionar ? iso => registrarManifestacion(l, iso) : undefined}
                  ocupado={guardando}
                />
              ))}
            </section>
          )}

          {/* ── Próximos: la entidad aún no los publica ── */}
          {radar.proximos.length > 0 && (
            <section className="space-y-2 pt-4">
              <h2 className="text-sm font-semibold text-gray-500">
                {TEXTO_PUBLICACION.proximos}
                <span className="ml-2 font-normal text-gray-400">{radar.proximos.length}</span>
              </h2>
              <p className="text-xs text-gray-500">{TEXTO_PUBLICACION.proximos_detalle}</p>
              {radar.proximos.map(l => (
                <Fila
                  key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia} atenuada
                  puedeGestionar={puedeGestionar} uidQueMira={user?.uid} enRadar
                  onConfirmarSecop={puedeGestionar ? r => responderSecop(l, r) : undefined}
                  onDescartar={puedeGestionar ? () => setDescartando(l) : undefined}
                  ocupado={guardando}
                />
              ))}
            </section>
          )}

          {radar.proximosSalieron.length > 0 && (
            <details className="pt-4">
              <summary className="text-sm font-semibold text-gray-500 cursor-pointer">
                {TEXTO_PUBLICACION.salieron}
                <span className="ml-2 font-normal text-gray-400">{radar.proximosSalieron.length}</span>
              </summary>
              <div className="space-y-2 pt-2">
                {radar.proximosSalieron.map(l => (
                  <Fila
                    key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia} atenuada
                    puedeGestionar={puedeGestionar} uidQueMira={user?.uid} enRadar
                    onConfirmarSecop={puedeGestionar ? r => responderSecop(l, r) : undefined}
                    onDescartar={puedeGestionar ? () => setDescartando(l) : undefined}
                    ocupado={guardando}
                  />
                ))}
              </div>
            </details>
          )}

          {/* ── 15 (8-dic-2026) · Lo que no entró a la cola ──
              Antes esta sección era «Llegaron tarde» y LISTABA filas: las que
              el radar trajo con la manifestación inferida como cerrada, bajo el
              rótulo «No había nada que hacer». Por decisión de Giovanny del
              7-dic-2026 esas filas ya no se apartan — están en la bandeja,
              marcadas `MANIFESTACION_SIN_CONFIRMAR` y trabajables — y la frase
              se borró por falsa: cuando solo se infiere, la puerta podría estar
              abierta.
              Lo que queda es el contador del #316, que no es inferencia: el
              cierre de ofertas vencido es un dato de la fuente. Por eso la
              sección ya no tiene filas ni contador de cola, solo la cifra de la
              última corrida. */}
          {vencidasCorrida !== null && (
            <section className="space-y-2 pt-4">
              <h2 className="text-sm font-semibold text-gray-500">
                {TEXTO_MANIFESTACION.seccion_no_creadas}
              </h2>
              <p className="text-xs text-gray-500">
                {TEXTO_MANIFESTACION.subtitulo_no_creadas}
              </p>
              <p className="text-xs text-gray-500">
                La última corrida del radar ({vencidasCorrida.dia_corrida}) dejó
                de crear <strong>{vencidasCorrida.procesos}</strong> documento(s)
                {' '}por este motivo ({fmtMoney(vencidasCorrida.valor_total)} en
                {' '}total).
              </p>
            </section>
          )}

        </div>
      )}

      {/* ══════════════════ SE VENCIERON ══════════════════
          Solo gerencia. No es una pestaña: es la cuenta de lo que se dejó
          pasar, separando lo que el radar trajo tarde de lo que esperó en la
          cola. Cuenta desde la entrega; lo anterior se abre aparte. */}
      {seccion === 'vencidas' && !cargando && cargada && (
        <div className="space-y-4">
          <p className="text-xs">
            <button onClick={() => cambiarSeccion('radar')}
              className="text-brand-700 font-medium hover:underline">← Volver al Radar</button>
          </p>
          <p className="text-sm text-gray-700">
            <strong>{totalVencidas}</strong> desde el {fechaEnPalabras(fechaEntrega)}.
            {' '}Lo vencido antes no se cuenta aquí: está abajo, para consulta.
          </p>

          {([
            [TEXTO_ALCANZABLE.esperando, TEXTO_ALCANZABLE.esperando_detalle, vencidas.esperando],
            [TEXTO_ALCANZABLE.llegaron, TEXTO_ALCANZABLE.llegaron_detalle, vencidas.llegaron],
          ] as const).map(([titulo, detalle, filas]) => (
            <section key={titulo} className="space-y-2">
              <h2 className="text-sm font-semibold text-gray-700">
                {titulo}
                <span className="ml-2 font-normal text-gray-400">{filas.length}</span>
              </h2>
              <p className="text-xs text-gray-500">{detalle}</p>
              {filas.map(filaVencida)}
            </section>
          ))}

          <section className="space-y-2 pt-3 border-t border-gray-200">
            <button onClick={() => setVerAnteriores(v => !v)}
              className="text-sm font-semibold text-gray-500 hover:text-gray-800">
              {verAnteriores ? '▾' : '▸'} {TEXTO_ALCANZABLE.anteriores}
              <span className="ml-2 font-normal text-gray-400">{vencidas.anteriores.length}</span>
            </button>
            {verAnteriores && vencidas.anteriores.map(filaVencida)}
          </section>
        </div>
      )}

      {/* ══════════════════ CERRADAS ══════════════════ */}
      {seccion === 'cerradas' && !cargando && (
        <div className="space-y-2">
          {/* Arranca VACÍA y eso es lo esperado: lo cerrado que había era del
              registro anterior, que ya no se pinta. El texto lo dice en vez de
              dejar un hueco que se lee como error. */}
          {cerradas.length === 0
            ? <Vacio texto="Aquí verás los procesos trabajados en el panel cuando se conozca su resultado." />
            : cerradas.map(l => <Fila key={l.id} l={l} hoy={hoy} horasUtilesDia={horasUtilesDia} puedeGestionar={puedeGestionar} uidQueMira={user?.uid} />)}
        </div>
      )}

      {/* ═════════════ CANCELADOS EN SECOP (no es pestaña) ═════════════ */}
      {seccion === 'canceladas' && !cargando && (
        <div className="space-y-2">
          <p className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded px-2.5 py-1.5">
            La entidad los canceló o los suspendió en SECOP y nadie de NEG los
            había tomado, así que salieron de la cola. Quedan acá para poder
            consultarlos. La fecha es el día en que el radar lo vio: el dato
            abierto no publica cuándo se canceló.
          </p>
          {canceladas.length === 0
            ? <Vacio texto="No hay procesos cancelados en la fuente." />
            : canceladas.map(l => (
              <div key={l.id} className="space-y-0.5">
                <Fila l={l} hoy={hoy} horasUtilesDia={horasUtilesDia}
                  puedeGestionar={false} uidQueMira={user?.uid} />
                <p className="text-xs text-gray-500 pl-2">{fraseCanceladoEnSecop(l)}</p>
              </div>
            ))}
        </div>
      )}

      {/* ── Admitir, con las fechas que el origen no trae ── */}
      <ModalAdmitir
        abierto={!!admitiendo}
        licitacion={admitiendo}
        hubeManifestacion={huboFaseManifestacion(
          admitiendo?.radar?.fase, admitiendo?.radar?.fases_previas,
        )}
        guardando={guardando}
        onCerrar={() => setAdmitiendo(null)}
        asignables={asignables}
        onConfirmar={confirmarAdmision}
      />

      {/* ── Descartar desde la bandeja ── */}
      <ModalDescartar
        abierto={!!descartando}
        lexicoParticipo={lexicoParticipo(descartando?.radar)}
        onCerrar={() => setDescartando(null)}
        onConfirmar={descartar}
      />

      {/* ── Modal de intercambio ── */}
      <Modal
        isOpen={!!intercambio}
        title="Subir a la capacidad de la semana"
        onClose={() => setIntercambio(null)}
        size="md"
        actions={[
          { label: 'Cancelar', onClick: () => setIntercambio(null), variant: 'secondary' },
          {
            label: guardando ? 'Registrando…' : 'Intercambiar',
            onClick: confirmarIntercambio,
            variant: 'primary',
            disabled: guardando || !saleId || !motivoInt.trim(),
          },
        ]}
      >
        {intercambio && (
          <div className="space-y-4 text-sm">
            <p className="text-gray-700">
              Entra <strong>{intercambio.numero_proceso}</strong>. La capacidad es de{' '}
              <strong>{reparto.capacidad}</strong> a la semana, así que alguna tiene que salir.
            </p>
            <SelectField
              label="¿Cuál baja?"
              value={saleId}
              onChange={setSaleId}
              options={[
                { value: '', label: 'Elegir…' },
                ...reparto.dentro.map(l => ({
                  value: l.id,
                  label: `${l.numero_proceso} — ${sinOfertasAun(l, hoy) !== null
                    ? TEXTO_ALCANZABLE.cierre_provisional.toLowerCase() : 'cierra'} ${fFecha(l.cronograma.cierre)}`,
                })),
              ]}
            />
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                ¿Por qué este cambio? <span className="text-red-600">*</span>
              </label>
              <textarea
                value={motivoInt}
                onChange={e => setMotivoInt(e.target.value)}
                rows={3}
                placeholder="Ej.: cierra antes y el pliego ya está leído"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm
                           focus:outline-none focus:ring-2 focus:ring-brand-600/30 focus:border-brand-600"
              />
              <p className="text-xs text-gray-500 mt-1">
                Queda escrito en los dos procesos. Sin motivo no se puede intercambiar.
              </p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

// ────────────────────────────────────────────────────────────────────────────

function Vacio({ texto }: { texto: string }) {
  return (
    <div className="p-6 text-center text-sm text-gray-500 bg-white border border-gray-200 rounded-lg">
      {texto}
    </div>
  )
}

/**
 * POR QUÉ EL RADAR LO TRAJO, en la fila y no escondido en el detalle.
 *
 * La decisión de triage es "¿esto es nuestro?", y se toma mucho mejor sabiendo
 * si entró porque el vocabulario reconoció el objeto o porque el código tiene
 * una adjudicación probada con el texto en silencio. Sin esto, 111 filas se
 * ven todas iguales y la única forma de distinguirlas es abrirlas.
 *
 * Los términos se muestran COMPLETOS: son la evidencia de la coincidencia, y
 * esconderlos detrás de un tooltip obliga a pasar el mouse por cada fila para
 * enterarse de lo único que explica por qué está ahí.
 */
function Procedencia({ radar }: { radar: ProcedenciaRadar }) {
  const sinFecha = radar.origen_fecha === 'ninguna'
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
      {/* ── EL CHIP DE LA SEÑAL SALIÓ DE LA BANDEJA (26-dic-2026) ─────────────
          Decía CÓMO entró —código en familia, pista secundaria, solo texto— y
          al comercial eso no le sirve para decidir: le sirve el objeto, la
          fecha y el plazo. Peor: en ámbar sobre los de pista secundaria era la
          marca que los separaba del resto, y separarlos es justo lo que se
          quitó. La señal sigue EN EL DATO (y la explicación, en el detalle del
          proceso); lo que se fue es la etiqueta que clasificaba a la vista.
          Los términos que coincidieron SÍ se quedan: son el porqué, en
          palabras, y eso cualquiera lo lee. */}
      {radar.fase && (
        // La fase, TAL CUAL la dice el origen. Lo que significa para poder
        // presentarse —que en menor cuantía una fase de oferta quiere decir
        // que la manifestación ya pasó— es el bloque siguiente; acá solo se
        // muestra el hecho.
        <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700">
          {radar.fase}
        </span>
      )}
      {radar.terminos.length > 0 && (
        <span className="text-gray-600">
          <span className="text-gray-400">términos:</span> {radar.terminos.join(' · ')}
        </span>
      )}
      <span
        className={sinFecha
          ? 'px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium'
          : 'text-gray-500'}
        title={sinFecha
          ? 'El origen no trae ninguna fecha utilizable. Estas filas no entran por la corrida automática: llegaron por un barrido autorizado del backlog.'
          : undefined}
      >
        {sinFecha ? '⏳ ' : ''}{ORIGEN_FECHA_LABEL[radar.origen_fecha]}
      </span>
      <span className="ml-auto text-gray-400" title={radar.corrida ?? 'corrida sin sellar'}>
        léxico {radar.vocabulario_version}
      </span>
    </div>
  )
}

interface FilaProps {
  l: LicitacionConId
  hoy: string
  /** Viene de `configuracion/licitaciones` — el reloj de ventana lo necesita. */
  horasUtilesDia: number
  enCapacidad?: boolean
  atenuada?: boolean
  puedeGestionar: boolean
  /**
   * Quién está mirando. Solo para decidir si ESTE proceso es prioridad SUYA:
   * la marca «Prioritario» es relativa a quien lee, no una propiedad del
   * documento (para gerencia, que ve el reparto entero, el chip 👤 de siempre
   * sigue diciendo de quién es cada uno).
   */
  uidQueMira?: string
  /** En la sección del radar la fila muestra la procedencia y el triage. */
  enRadar?: boolean
  /** Ya no alcanza, y por qué. Se dice en la fila, no solo en el encabezado. */
  noAlcanza?: NoAlcanza
  onSubir?: () => void
  /** Escribir la fecha de manifestación sin salir de la fila. */
  onManifestacion?: (iso: string) => void
  onLiberar?: () => void
  onAdmitir?: () => void
  /** Responder «¿ya está en SECOP?». */
  onConfirmarSecop?: (r: RespuestaSecop) => void
  onDescartar?: () => void
  /** Por qué se pregunta si sigue abierto. */
  motivoSinFecha?: string | null
  onDejarSinFecha?: () => void
  /** Hay una escritura en vuelo: no se acepta un segundo clic. */
  ocupado?: boolean
}

function Fila({
  l, hoy, horasUtilesDia, enCapacidad, atenuada, enRadar, noAlcanza, uidQueMira,
  onSubir, onLiberar, onAdmitir, onDescartar, onManifestacion, onConfirmarSecop, ocupado,
  motivoSinFecha, onDejarSinFecha,
}: FilaProps) {
  const [fechaManif, setFechaManif] = useState('')
  // Una solicitud de cotización aún no es proceso: sin semáforo.
  const esCotizacion = l.puerta?.motivo_duda === PIDE_COTIZACION
  const sinOfertas = sinOfertasAun(l, hoy)
  // En pliego confirmado la manifestación todavía no abre: no hay qué verificar.
  const situacionSecop = situacionEnSecop(l, hoy)
  const sinPublicar = situacionSecop === 'no_aparece'
  const verificarManif = !sinPublicar && enRadar === true && pideVerificarManifestacion(l)
    && !esFaseDeObservaciones(l.fase_actual)
  const sinCierre = enRadar === true && cierreIsoDe(l) === null
  const esMiPrioridad = esPrioritarioPara(l, uidQueMira)
  const ventana = evaluarVentana(isoDe(l.cronograma.cierre), l.modalidad, hoy, horasUtilesDia)
  // Informar, no decidir: la fila se queda donde está y dice en qué se mete
  // quien la tome. Mismo criterio que el rojo informado.
  const alFilo = noAlcanza || sinPublicar ? null : avisoAlFilo(l, hoy, horasUtilesDia)
  // v1.2 · El chip solo sale en `sin_confirmar`. En «llegaron tarde» y en la
  // cola de gerencia el encabezado de la sección ya lo dice, y repetir ahí
  // «falta la fecha» convertiría en reclamo lo que no lo es: en el primero
  // nadie pudo registrarla, y en el segundo el dato ya no sirve de nada.
  const faltaManifestacion = !noAlcanza && !verificarManif && !sinPublicar
    && clasificarManifestacion(l, hoy) === 'sin_confirmar'
  const fuente = lecturaDeLaFuente(l)
  const haySorteo = l.cronograma.sorteo !== null
  const sorteo = haySorteo ? frasesSorteo(l.manifestaciones, probabilidadSorteo(l.manifestaciones)) : null
  const gobierna = fechaQueGobierna(l)
  // Una manifestación ya vencida no se anuncia como plazo por cumplir.
  const correManif = !sinPublicar && gobierna.por === 'manifestacion'
    && gobierna.fecha !== null && gobierna.fecha >= hoy
  const manif = l.cronograma.manifestacion
  const manifAbierta = l.cronograma_abierto?.manifestacion
  const leidoEn = manif && l.manifestacion_registro?.fuente === 'dato_abierto'
    ? l.cronograma_abierto?.leido_en : undefined
  const difieren = !!manif && !!manifAbierta && !mismoInstante(manif, manifAbierta)

  return (
    <div className={`bg-white border rounded-lg p-3 ${atenuada ? 'border-gray-200 opacity-70' : 'border-gray-300'}`}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        <Link
          to={`/licitaciones/${l.id}`}
          className="font-mono text-sm font-semibold text-brand-700 hover:underline"
        >
          {l.consecutivo || l.numero_proceso}
        </Link>
        {l.consecutivo && (
          <span className="font-mono text-xs text-gray-500">{l.numero_proceso}</span>
        )}
        {!esCotizacion && (
          <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${SEMAFORO_CHIP[l.semaforo]}`}>
            {l.semaforo}
          </span>
        )}
        <span className="px-2 py-0.5 rounded text-[11px] bg-gray-100 text-gray-700">
          {ESTADO_LICITACION_LABEL[l.estado]}
        </span>
        <span className="px-2 py-0.5 rounded text-[11px] bg-gray-100 text-gray-600">
          {MODALIDAD_LICITACION_LABEL[l.modalidad]}
        </span>
        {l.migrado && (
          <span className="px-2 py-0.5 rounded text-[11px] bg-gray-100 text-gray-500" title="Registro histórico importado: sin consecutivo de la serie LIC">
            histórico
          </span>
        )}
        {l.override_manual && (
          <span className="px-2 py-0.5 rounded text-[11px] bg-orange-100 text-orange-800"
            title={`${l.override_manual.motivo}`}>
            trabajada con override
          </span>
        )}
        {/* LA MARCA DE PRIORIDAD — relativa a quien mira, no del documento.
            Dice lo que significa asignar («Prioritario») y QUIÉN lo puso de
            primero, que es la parte que le da peso: viene de gerencia, no de
            un orden que el panel se inventó. Va antes del chip 👤 porque es lo
            que cambia el trabajo de hoy; el 👤 dice de quién es. */}
        {esMiPrioridad && (
          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-brand-100 text-brand-800"
            title="Te lo asignaron como prioritario. Los demás procesos siguen siendo tuyos: este va primero.">
            ⭐ {TEXTO_ASIGNACION.chip_prioritario}
            {l.asignacion_registro?.por_nombre
              ? ` · asignado por ${l.asignacion_registro.por_nombre}`
              : ''}
          </span>
        )}
        {/* Cambio A · quién responde. Solo con asignación FORMAL: el
            `responsable_uid` de un histórico es el uid de quien corrió la
            importación, y pintarlo acá diría que el proceso tiene dueño. */}
        {tieneAsignacionFormal(l) && (
          <span className="px-2 py-0.5 rounded text-[11px] bg-brand-50 text-brand-700"
            title={`Asignado por ${l.asignacion_registro?.por_nombre ?? '—'}`}>
            👤 {l.responsable_nombre?.trim() || l.responsable_uid}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {onLiberar && (
            <button onClick={onLiberar}
              className="text-xs text-gray-500 hover:text-gray-800 underline"
              title="Quitar la fijación manual y volver al orden por fecha de cierre">
              liberar cupo
            </button>
          )}
          {onSubir && (
            <button onClick={onSubir}
              className="px-2.5 py-1 rounded border border-brand-600 text-brand-700 text-xs font-medium hover:bg-brand-50">
              Subir a capacidad
            </button>
          )}
          {onDejarSinFecha && (
            <button onClick={onDejarSinFecha} disabled={ocupado}
              className="px-2.5 py-1 rounded border border-gray-300 text-gray-600 text-xs
                         font-medium hover:border-brand-600 hover:text-brand-700 disabled:opacity-50"
              title={`Sigue abierto: se vuelve a preguntar en ${DIAS_SIN_FECHA} días hábiles`}>
              Dejar {DIAS_SIN_FECHA} días más
            </button>
          )}
          {onDescartar && (
            <button onClick={onDescartar} disabled={ocupado}
              className="px-2.5 py-1 rounded border border-gray-300 text-gray-600 text-xs
                         font-medium hover:border-red-400 hover:text-red-700 disabled:opacity-50"
              title="Descartar con motivo. Es reversible: se puede reabrir en evaluación.">
              Descartar
            </button>
          )}
          {onAdmitir && (
            <button onClick={onAdmitir} disabled={ocupado}
              className="px-2.5 py-1 rounded bg-brand-600 hover:bg-brand-700 text-white
                         text-xs font-semibold disabled:opacity-50"
              title="Pasa a evaluación y entra a competir por el cupo de la semana. No gasta consecutivo.">
              Admitir
            </button>
          )}
        </div>
      </div>

      {motivoSinFecha && (
        <p className="mt-1.5 text-[11px] font-medium text-amber-800">{motivoSinFecha}</p>
      )}
      <p className="mt-1.5 text-sm text-gray-800 line-clamp-2">{l.objeto || '—'}</p>
      <p className="text-xs text-gray-500">
        {l.entidad.nombre || 'Entidad sin registrar'}
        {l.entidad.ciudad ? ` · ${l.entidad.ciudad}` : ''}
        {l.presupuesto_oficial > 0 ? ` · ${fmtMoney(l.presupuesto_oficial)}` : ''}
      </p>

      {/* Aviso DERIVADO al leer (27-dic-2026), igual que el de mipymes: el
          criterio del filtro se afinó después de que el Radar ya hubiera
          traído estos procesos, y los documentos NO se reescriben —ni el
          estado, ni la admisión, ni la asignación—. Solo en los vivos: lo
          cerrado o descartado ya no se puede descartar. */}
      {esLicitacionActiva(l.estado) && avisoPorObjeto(l.objeto) && (
        <p className="mt-1 px-2 py-0.5 rounded text-[11px] bg-amber-50 text-amber-800
                      border border-amber-200">
          ⚠ {avisoPorObjeto(l.objeto)}
        </p>
      )}

      {/* Supera lo que NEG puede sola. Derivado al leer, como el aviso de
          arriba: no se guarda ni saca el proceso de ninguna parte. */}
      {enRadar && superaCapacidadNeg(l) && (
        <p className="mt-1 px-2 py-0.5 rounded text-[11px] bg-amber-50 text-amber-800
                      border border-amber-200">
          ⚠ {TEXTO_SOBRE_CAPACIDAD}
        </p>
      )}

      {/* Fuera de la zona principal (4-dic-2026): se MUESTRA, no se filtra.
          Boyacá y Antioquia entran al radar porque NEG tiene cuadrilla y ya
          ganó en los dos; la etiqueta está para que quien mira sepa que esa
          fila no es de Bogotá antes de abrirla, no para penalizarla. Lleva el
          departamento al lado porque «fuera de zona» sin decir de dónde
          obliga a abrir la fila para averiguarlo. */}
      {fueraDeZonaPrincipal(l) && (
        <p className="mt-1 flex flex-wrap items-center gap-1">
          <span
            className="inline-block px-2 py-0.5 rounded text-[11px] bg-gray-100
                       text-gray-700 border border-gray-300"
            title={'NEG está domiciliada en Bogotá. Este proceso es de otro '
              + 'departamento: si saliera limitado a MiPyme del territorio, '
              + 'NEG quedaría fuera. Si el chip ámbar no aparece, el monto '
              + 'está por encima del umbral y la convocatoria no se puede '
              + 'limitar.'}
          >
            📍 {ETIQUETA_FUERA_DE_ZONA} · {l.entidad.departamento}
          </span>
          {/* Aviso derivado al leer (27-dic-2026): no es el semáforo y no se
              guarda. Dice que PUEDE estar limitado; lo confirma el pliego. */}
          {avisarLimitacionMipyme({
            departamento: l.entidad.departamento,
            presupuesto: l.presupuesto_oficial,
            anio: anioDeHoy(),
          }) && (
            <span
              className="inline-block px-2 py-0.5 rounded text-[11px] bg-amber-50
                         text-amber-800 border border-amber-200"
              title="Puede estar limitado a mipymes de la zona: verifícalo en el pliego"
            >
              ⚠ puede ser solo para mipymes de la zona
            </span>
          )}
        </p>
      )}

      {enRadar && l.radar && <Procedencia radar={l.radar} />}
      {enRadar && l.puerta?.por_verificar && l.puerta.motivo_duda && (
        <p className="mt-1 px-2 py-0.5 rounded text-[11px] bg-amber-50 text-amber-800
                      border border-amber-200">
          Por verificar: {l.puerta.motivo_duda}
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
        {/* Lo que dice la FUENTE (4-dic-2026). Va PRIMERO entre los chips: si
            la entidad canceló el proceso, es lo primero que hay que saber
            antes de mirar cuántos días quedan. Y el texto cambia según haya
            o no una decisión de NEG encima — nunca la contradice. */}
        {fuente.detenido && (
          <span
            className={fuente.decidido_por_persona
              ? 'px-2 py-0.5 rounded bg-gray-100 text-gray-700 border border-gray-300'
              : 'px-2 py-0.5 rounded bg-red-50 text-red-800 border border-red-200 font-medium'}
            title={'Dato de SECOP II (`estado_del_procedimiento`), refrescado '
              + 'en cada corrida del radar. El estado de NEG no se toca.'}
          >
            ⛔ {fuente.frase}
          </span>
        )}
        {alFilo && (
          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
            ⏱ {alFilo}
          </span>
        )}
        {faltaManifestacion && (
          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200"
            title={TEXTO_MANIFESTACION.tooltip_sin_confirmar}>
            {TEXTO_MANIFESTACION.chip_sin_confirmar}
          </span>
        )}
        {correManif && (
          <span
            className="px-2 py-0.5 rounded bg-brand-50 text-brand-800 font-medium"
            title={`Cierre: ${fFecha(l.cronograma.cierre)}`}
          >
            {`Manifestar interés hasta el ${fManifestacion(manif, manifAbierta)}`}
          </span>
        )}
        {recienPublicado(l.publicado_en_secop_el, hoy) && (
          <span className="px-2 py-0.5 rounded bg-brand-50 text-brand-800 border border-brand-200 font-medium">
            {TEXTO_PUBLICACION.ya_publicado}
          </span>
        )}
        {sinPublicar ? (
          <span className="text-gray-500">
            {l.cronograma.manifestacion
              ? `Manifestación prevista: ${fManifestacion(manif, manifAbierta)} · ` : ''}
            Cierre previsto: {fFecha(l.cronograma.cierre)}
          </span>
        ) : noAlcanza ? (
          <span
            className="px-2 py-0.5 rounded bg-gray-200 text-gray-700 font-medium"
            title={`Cierre: ${fFecha(l.cronograma.cierre)}`}
          >
            {noAlcanza.frase}
          </span>
        ) : correManif && !sinOfertas ? null : sinCierre ? (
          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
            {TEXTO_ALCANZABLE.sin_fecha}
          </span>
        ) : sinOfertas ? (
          <>
            <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 border border-gray-300 font-medium">
              {TEXTO_ALCANZABLE[sinOfertas]}
            </span>
            <span className="text-gray-500">
              {TEXTO_ALCANZABLE.cierre_provisional} {fFecha(l.cronograma.cierre)}
            </span>
            {pideVerificarSiContinua(cierreIsoDe(l), hoy) && (
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                {TEXTO_ALCANZABLE.verificar_continua}
              </span>
            )}
          </>
        ) : (
          <span className="text-gray-500">Cierra {fFecha(l.cronograma.cierre)}</span>
        )}
        {enCapacidad && !sinOfertas && (
          <span className={`px-2 py-0.5 rounded font-medium ${
            ventana.insuficiente ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'
          }`}>
            {ventana.insuficiente ? '⏱ ' : ''}{ventana.etiqueta}
          </span>
        )}
        {sorteo && (
          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
            🎲 {sorteo}
          </span>
        )}
        {l.estado === 'descartada' && l.motivo_descarte && (
          <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700">
            {MOTIVO_DESCARTE_LABEL[l.motivo_descarte as MotivoDescarte]}
          </span>
        )}
        {l.capacidad_manual && (
          <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-600"
            title={l.capacidad_manual.motivo}>
            {l.capacidad_manual.en_capacidad ? 'subida a mano' : 'bajada a mano'}
          </span>
        )}
      </div>

      {sinPublicar && (
        <p className="mt-1 text-[11px] text-amber-900">
          {TEXTO_PUBLICACION.sin_abrir}
          {onConfirmarSecop && (
            <button type="button" disabled={ocupado}
              onClick={() => onConfirmarSecop('publicado')}
              className="ml-2 underline hover:no-underline disabled:opacity-40">
              {TEXTO_PUBLICACION.ya_esta}
            </button>
          )}
        </p>
      )}
      {situacionSecop === 'por_confirmar' && (
        <MarcaPorConfirmar numero={l.numero_proceso} ocupado={ocupado}
          onResponder={onConfirmarSecop} />
      )}
      {difieren && (
        <p className="mt-1 text-[11px] text-gray-500">
          {`Manda la registrada: ${fManifestacion(manif, manifAbierta)} · Dato abierto: ${fFechaHora(manifAbierta)} (no coincide con la registrada)`}
        </p>
      )}
      {manif && l.manifestacion_registro?.fuente === 'ficha_buscador' && (
        <p className="mt-1 text-[11px] text-amber-800">
          {`Fecha de manifestación ${LEIDA_POR_EL_BUSCADOR}`}
        </p>
      )}
      {leidoEn && (
        <p className="mt-1 text-[11px] text-gray-500">
          {`Según dato abierto del ${fFecha(leidoEn)}. Confírmala en SECOP antes de decidir`}
        </p>
      )}

      {verificarManif && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]
                        bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
          <span className="font-medium text-amber-900">
            {TEXTO_ALCANZABLE.verificar_manifestacion}
          </span>
          {llevaAlIngreso(l.url_proceso)
            // Con la marca puesta, ella ya dice cómo buscarlo.
            ? situacionSecop === 'sin_duda'
              && <span className="text-amber-900">{TEXTO_PUBLICACION.sin_enlace}</span>
            : l.url_proceso && (
              <a href={l.url_proceso} target="_blank" rel="noreferrer"
                className="text-brand-700 hover:underline">Abrir en SECOP</a>
            )}
          {onManifestacion && (
            <span className="ml-auto flex items-center gap-1.5">
              <label className="text-amber-900">
                Fecha límite
                <input type="date" value={fechaManif}
                  onChange={e => setFechaManif(e.target.value)}
                  className="ml-1 border border-amber-300 rounded px-1.5 py-0.5 bg-white" />
              </label>
              <button disabled={ocupado || fechaManif === ''}
                onClick={() => onManifestacion(fechaManif)}
                className="px-2 py-0.5 rounded bg-brand-600 hover:bg-brand-700 text-white
                           font-medium disabled:opacity-50">
                Guardar
              </button>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
