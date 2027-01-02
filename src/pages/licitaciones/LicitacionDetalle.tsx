// Detalle de una licitación (1.4).
//
// Lo que este archivo tiene que hacer bien, por orden de importancia:
//
//  1. EL ROJO INFORMADO. Cuando el semáforo frena por MODALIDAD_SIN_HISTORIAL,
//     el usuario ve el texto de `limitaciones` del registro de versiones
//     LEÍDO DE FIRESTORE — que dice, entre otras cosas, que en 2023 la menor
//     cuantía produjo tres adjudicaciones. Un rojo sin ese contexto es una
//     orden; con él, es un dato para decidir.
//  2. LA CAPTURA AL PRESENTAR. Los tres datos (oferta, manifestaciones,
//     ofertas recibidas) solo existen en ese momento. Sin ellos no hay
//     `pctNeg`, ni `probabilidadSorteo`, ni con qué calibrar una v1.1.
//  3. LA CONFIDENCIALIDAD. Para `operacion_comercial` la pestaña de economía
//     NO EXISTE — ni deshabilitada, ni con un cartel de "sin acceso".
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Timestamp, doc, getDoc, updateDoc } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { useAuth } from '../../contexts/AuthContext'
import { toast } from '../../components/shared/Toast'
import {
  gestionaLicitacionesUI, veEconomiaLicitacionUI, cierraRevisionGerenciaUI,
  asignaLicitacionUI, esAsignableALicitacion,
} from '../../types/sigp/permisos'
import { listarAsignables } from '../../utils/sigp/tareas'
import type { PersonaAsignable } from '../../utils/sigp/tareas'
import { avisarAsignacionLicitacion } from '../../utils/sigp/avisoAsignacion'
import {
  ESTADO_LICITACION_LABEL, MODALIDAD_LICITACION_LABEL,
  MOTIVO_DESCARTE_LABEL, MOTIVO_SEMAFORO_LABEL,
  TRANSICIONES_LICITACION,
  lexicoParticipo,
  patchAvanzarLicitacion, patchDescartarLicitacion, patchReabrirLicitacion,
  patchAtenderAvisoFuente,
  patchOverrideSemaforo, patchPresentarLicitacion, patchCerrarConResultado,
  exigeConsecutivo, pctNeg, pctGanador,
  patchRegistrarManifestacion, patchCorregirManifestacion, patchJustificarRevisionGerencia,
  patchMarcarRevisadaGerencia,
  patchAsignarResponsable, tieneAsignacionFormal, esLicitacionTerminal,
  esLicitacionActiva,
} from '../../types/sigp/licitacion'
import type { DatosCumplimiento, EstadoLicitacion, Licitacion } from '../../types/sigp/licitacion'
import { avisarLimitacionMipyme, probabilidadSorteo } from '../../utils/sigp/semaforo'
import { avisoPorObjeto } from '../../utils/sigp/filtroObjeto'
import { anioDeHoy } from '../../utils/sigp/secopMapeo'
import {
  manifestacionCerrada, faltaFechaManifestacion,
  clasificarManifestacion, compuertaManifestacion, TEXTO_MANIFESTACION,
  sinOfertasAun, cierreIsoDe, TEXTO_ALCANZABLE, fraseCanceladoEnSecop,
} from '../../utils/sigp/bandejaLicitaciones'
import { PIDE_COTIZACION } from '../../utils/sigp/puertaLote'
import { LEIDA_POR_EL_BUSCADOR } from '../../utils/sigp/puertaEscritura'
import { pideVerificarSiContinua } from '../../utils/sigp/faseSecop'
import { SEMAFORO_CHIP } from '../../utils/sigp/bandejaLicitaciones'
import {
  evaluarVentana, isoLocal, frasesSorteo, REFERENCIA_OFERTA, fueraDeBanda,
} from '../../utils/sigp/ventanaLicitacion'
import { bloqueoPresentacion } from '../../utils/sigp/cumplimiento'
import { useCriterioSemaforo, useConfigLicitaciones } from '../../hooks/sigp/useLicitaciones'
import { useConsecutivo } from '../../hooks/sigp/useConsecutivo'
import { fmtMoney, fmtNum } from '../../utils/sigp/formato'
import EconomiaLicitacion from '../../components/sigp/licitaciones/EconomiaLicitacion'
import AdjuntosLicitacion from '../../components/sigp/licitaciones/AdjuntosLicitacion'
import ChecklistRequisitos from '../../components/sigp/licitaciones/ChecklistRequisitos'
import { useRequisitos } from '../../hooks/sigp/useRequisitos'
import ModalPresentar from '../../components/sigp/licitaciones/ModalPresentar'
import ModalResultado from '../../components/sigp/licitaciones/ModalResultado'
import ModalOverride from '../../components/sigp/licitaciones/ModalOverride'
import ModalDescartar from '../../components/sigp/licitaciones/ModalDescartar'
import {
  llevaAlIngreso, patchConfirmacionSecop, respuestaVigente, situacionEnSecop, TEXTO_PUBLICACION,
} from '../../utils/sigp/publicacionSecop'
import MarcaPorConfirmar from './MarcaPorConfirmar'
import LineaConfirmacion from './LineaConfirmacion'
import {
  patchDeshacerConfirmacion, sePuedeDeshacer,
} from '../../utils/sigp/confirmacionBuscador'
import { isoEnBogota } from '../../utils/sigp/calendarioColombia'

type LicDoc = Licitacion & { id: string }

const fFecha = (ts: { toDate?: () => Date } | null | undefined): string => {
  const d = ts?.toDate?.()
  return d ? d.toLocaleDateString('es-CO', {
    day: '2-digit', month: 'long', year: 'numeric', timeZone: 'America/Bogota',
  }) : '—'
}
const isoDe = (ts: { toDate?: () => Date } | null | undefined): string | null => {
  const d = ts?.toDate?.()
  return d ? isoLocal(d) : null
}

export default function LicitacionDetalle() {
  const { licitacionId } = useParams<{ licitacionId: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()
  const { obtener } = useConsecutivo()
  const { horasUtilesDia } = useConfigLicitaciones(true)

  const puedeGestionar = gestionaLicitacionesUI(user?.rol)
  const veEconomia = veEconomiaLicitacionUI(user?.rol)
  const puedeAsignar = asignaLicitacionUI(user?.rol)

  const [lic, setLic] = useState<LicDoc | null>(null)
  const [cargando, setCargando] = useState(true)
  const [aplicando, setAplicando] = useState(false)
  const [tab, setTab] = useState<'proceso' | 'economia'>('proceso')

  const cargar = async () => {
    if (!licitacionId) return
    setCargando(true)
    try {
      const s = await getDoc(doc(db, 'licitaciones', licitacionId))
      setLic(s.exists() ? ({ id: s.id, ...s.data() } as LicDoc) : null)
    } catch {
      toast('No se pudo cargar la licitación', 'error')
      setLic(null)
    } finally { setCargando(false) }
  }
  useEffect(() => { void cargar() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [licitacionId])

  // El texto del criterio se lee del REGISTRO, no del bundle.
  const { limitaciones, definicion } = useCriterioSemaforo(!!lic, lic?.semaforo_version ?? null)

  const [modal, setModal] = useState<'presentar' | 'resultado' | 'override' | 'descartar' | null>(null)
  const [destinoResultado, setDestinoResultado] = useState<'adjudicada' | 'perdida'>('adjudicada')
  // v1.2 · El dato que solo está en el portal, y la justificación de la cola.
  const [fechaManif, setFechaManif] = useState('')
  // `null` = cerrado; texto = la fecha nueva que se está escribiendo.
  const [corrigiendo, setCorrigiendo] = useState<string | null>(null)
  const [justificacion, setJustificacion] = useState('')
  // Cambio A · el reparto del trabajo.
  const [personas, setPersonas] = useState<PersonaAsignable[]>([])
  const [asignadoUid, setAsignadoUid] = useState('')

  // Solo quien puede asignar carga la lista: para los demás es una lectura de
  // `users` que no alimenta nada en pantalla.
  useEffect(() => {
    if (!puedeAsignar) { setPersonas([]); return }
    listarAsignables()
      .then(ps => setPersonas(ps.filter(p => esAsignableALicitacion(p.rol))))
      .catch(() => setPersonas([]))
  }, [puedeAsignar])

  const hoy = useMemo(() => isoLocal(new Date()), [])

  // ── Invariante 8: el gate de cumplimiento, YA OPERATIVO (A.2b) ──
  // Hasta el A.2a esta lista era VACÍA y presentar quedaba bloqueado con
  // `SIN_REQUISITOS` — un botón muerto deliberado. Ahora lee los requisitos
  // REALES de la subcolección.
  //
  // Solo cuentan los ACTIVOS: un requisito marcado como mal creado no es un
  // pendiente ni un incumplido, es un renglón que nunca debió estar. Ver el
  // campo `activo` de `requisito.ts`.
  //
  // Un solo punto: lo que se pasa al patch builder es exactamente lo que se
  // evalúa para el aviso, así que el texto nunca puede contradecir al botón.
  const requisitosApi = useRequisitos(licitacionId, user?.uid ?? '')
  const requisitosLic = requisitosApi.requisitos
  const cumplimiento: DatosCumplimiento = useMemo(
    () => ({ requisitos: requisitosLic.filter(r => r.activo) }),
    [requisitosLic],
  )
  const bloqueo = useMemo(
    () => bloqueoPresentacion(cumplimiento.requisitos, cumplimiento.override),
    [cumplimiento],
  )

  if (cargando) return <p className="text-sm text-gray-500">Cargando…</p>
  if (!lic) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-gray-600">No se encontró la licitación.</p>
        <Link to="/licitaciones" className="text-sm text-brand-700 hover:underline">← Volver a la bandeja</Link>
      </div>
    )
  }

  const ventana = evaluarVentana(isoDe(lic.cronograma.cierre), lic.modalidad, hoy, horasUtilesDia)
  // Pliego o borrador: la fecha es provisional y no se cuenta como plazo.
  const sinOfertas = sinOfertasAun(lic, hoy)
  const haySorteo = lic.cronograma.sorteo !== null
  // v1.1: la menor cuantía ya no es roja. El panel deja de explicar por qué
  // NO y pasa a decir QUÉ VERIFICAR antes de comprometerse.
  const hayQueVerificar = lic.semaforo_motivos.includes('MENOR_CUANTIA')
  const rojoPorModalidad = lic.semaforo === 'rojo'
    && lic.semaforo_motivos.includes('MODALIDAD_SIN_HISTORIAL')
  const salidas = TRANSICIONES_LICITACION[lic.estado] ?? []
  // v1.2 · Las cuatro situaciones de la manifestación. La misma función que
  // reparte la bandeja decide acá: una sola definición para las dos pantallas.
  const situacionManif = clasificarManifestacion(lic, hoy)
  // La sección que pide la fecha sale también cuando la compuerta frena un
  // proceso ya admitido: un botón gris sin dónde anotarla sería una trampa.
  const pideFechaManif = situacionManif === 'sin_confirmar'
    || salidas.some(d => !compuertaManifestacion(lic, d).permite)
  const puedeCerrarRevision = cierraRevisionGerenciaUI(user?.rol)
  const esCotizacion = lic.puerta?.motivo_duda === PIDE_COTIZACION
  const manifSinConfirmar = lic.manifestacion_registro?.fuente === 'ficha_buscador'

  const respuesta = respuestaVigente(lic)

  const persistir = async (patch: Record<string, unknown> | null, ok: string) => {
    if (!patch) { toast('El movimiento no es válido desde este estado', 'error'); return false }
    setAplicando(true)
    try {
      await updateDoc(doc(db, 'licitaciones', lic.id), patch)
      toast(ok)
      await cargar()
      return true
    } catch {
      toast('No se pudo guardar', 'error')
      return false
    } finally { setAplicando(false) }
  }

  /** Avance simple. A `en_preparacion` quema el LIC en el MISMO patch. */
  const avanzar = async (destino: EstadoLicitacion) => {
    if (!user?.uid) return
    const ahora = Timestamp.now()
    let consecutivo: string | undefined
    if (exigeConsecutivo(destino, lic.migrado) && lic.consecutivo === '') {
      try {
        consecutivo = await obtener('LIC')
      } catch {
        toast('No se pudo generar el consecutivo — reintenta', 'error')
        return
      }
    }
    const patch = patchAvanzarLicitacion(
      lic, destino, { uid: user.uid }, ahora,
      consecutivo ? { consecutivo } : undefined,
    )
    await persistir(patch, consecutivo
      ? `${consecutivo} · ${ESTADO_LICITACION_LABEL[destino]}`
      : ESTADO_LICITACION_LABEL[destino])
  }

  /**
   * REGISTRA la fecha límite que está en el portal. El patch escribe la fecha
   * y la procedencia en el MISMO acto: una fecha sin quién la puso no se
   * distingue de una que trajo el radar, y el radar no la trae nunca.
   */
  const registrarManifestacion = async () => {
    if (!user?.uid || !fechaManif) return
    // Mediodía local, igual que el resto de fechas tecleadas en el módulo: a
    // las 00:00 un corrimiento de zona la pasa al día anterior.
    const limite = Timestamp.fromDate(new Date(`${fechaManif}T12:00:00`))
    const patch = patchRegistrarManifestacion(lic, { uid: user.uid }, Timestamp.now(), limite)
    if (await persistir(patch, 'Fecha de manifestación registrada')) setFechaManif('')
  }

  /** Gerencia corrige la fecha mal escrita; `''` la quita. */
  const corregirManifestacion = async (iso: string) => {
    if (!user?.uid || !user.rol) return
    const cierre = cierreIsoDe(lic)
    if (iso && cierre !== null && iso > cierre && sinOfertas === null) {
      toast('La manifestación no puede ser posterior al cierre', 'error')
      return
    }
    if (iso === '' && !window.confirm('¿Quitar la fecha de manifestación?')) return
    if (iso !== '' && iso < hoy && !window.confirm(
      'Esa fecha ya pasó: el proceso saldrá del Radar. ¿Guardar?')) return
    const patch = patchCorregirManifestacion(
      lic, { uid: user.uid, rol: user.rol, nombre: user.nombre ?? '' }, Timestamp.now(),
      iso === '' ? null : Timestamp.fromDate(new Date(`${iso}T12:00:00`)))
    if (!patch) { toast('La fecha es la misma que ya está', 'error'); return }
    if (await persistir(patch, 'Fecha corregida')) setCorrigiendo(null)
  }

  const guardarJustificacion = async () => {
    if (!user?.uid) return
    const patch = patchJustificarRevisionGerencia(
      { uid: user.uid }, Timestamp.now(), justificacion)
    if (!patch) { toast('Hace falta escribir la justificación', 'error'); return }
    if (await persistir(patch, 'Justificación guardada')) setJustificacion('')
  }

  const marcarRevisada = async () => {
    if (!user?.uid || !user.rol) return
    const patch = patchMarcarRevisadaGerencia(
      lic, { uid: user.uid, rol: user.rol }, Timestamp.now())
    await persistir(patch, 'Revisión de gerencia cerrada')
  }

  /**
   * ASIGNA el proceso, y avisa por Tareas.
   *
   * Dos escrituras SIN transacción, a propósito y con la mitigación del
   * precedente (`FacturacionPagos`): la asignación es el acto y el aviso es su
   * consecuencia. Si el aviso falla, el proceso queda asignado y se ve en la
   * bandeja —que es lo que importa—; volver a asignar reintenta el aviso sin
   * duplicarlo, porque el id es determinístico. Al revés sería peor: un aviso
   * de algo que no se asignó.
   */
  const asignar = async () => {
    if (!user?.uid || !user.rol) return
    const p = personas.find(x => x.uid === asignadoUid)
    if (!p) { toast('Elige a quién asignar', 'error'); return }
    const ahora = Timestamp.now()
    const actor = { uid: user.uid, rol: user.rol, nombre: user.nombre ?? '' }
    const patch = patchAsignarResponsable(
      lic, actor, { uid: p.uid, nombre: p.nombre, rol: p.rol }, ahora)
    if (!patch) {
      toast(
        esLicitacionTerminal(lic.estado)
          ? 'Un proceso cerrado ya no se reparte'
          : 'Ese proceso ya está asignado a esa persona',
        'error',
      )
      return
    }
    const anterior = tieneAsignacionFormal(lic) ? lic.responsable_uid : null
    if (!(await persistir(patch, `Asignado a ${p.nombre}`))) return
    setAsignadoUid('')

    // El aviso, best-effort y compartido con «admitir y asignar» de la bandeja
    // (`utils/sigp/avisoAsignacion.ts`): dos puertas al mismo acto, una sola
    // implementación. El porqué de que no vaya en transacción vive allá.
    const ok = await avisarAsignacionLicitacion({
      licitacionId: lic.id,
      referencia: lic.consecutivo !== '' ? lic.consecutivo : lic.numero_proceso,
      objeto: lic.objeto,
      asignado: { uid: p.uid, nombre: p.nombre },
      actor: { uid: user.uid, nombre: user.nombre ?? '' },
      anterior,
      ahora,
    })
    if (!ok) toast('Quedó asignado, pero el aviso de Tareas no se pudo crear', 'error')
  }

  return (
    <div className="space-y-5">
      <Link to="/licitaciones" className="text-sm text-brand-700 hover:underline">← Bandeja</Link>

      {/* ── Encabezado ── */}
      <header className="bg-white border border-gray-300 rounded-lg p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono text-xl font-semibold text-gray-900">
            {lic.consecutivo || lic.numero_proceso}
          </h1>
          {lic.consecutivo && (
            <span className="font-mono text-sm text-gray-500">{lic.numero_proceso}</span>
          )}
          {!esCotizacion && (
            <span className={`px-2 py-0.5 rounded text-xs font-semibold ${SEMAFORO_CHIP[lic.semaforo]}`}>
              {lic.semaforo}
            </span>
          )}
          <span className="px-2 py-0.5 rounded text-xs bg-gray-100 text-gray-700">
            {ESTADO_LICITACION_LABEL[lic.estado]}
          </span>
          {lic.migrado && (
            <span className="px-2 py-0.5 rounded text-xs bg-gray-100 text-gray-500"
              title="Histórico importado del registro CM-FT-CPG-26 — sin consecutivo de la serie LIC">
              histórico
            </span>
          )}
        </div>
        <p className="mt-2 text-sm text-gray-800">{lic.objeto || '—'}</p>
        {/* Aviso DERIVADO al leer (27-dic-2026), igual que el de mipymes: el
            criterio del filtro se afinó después de que el Radar ya hubiera
            traído estos procesos, y los documentos NO se reescriben. Solo en
            los vivos: lo cerrado o descartado ya no se puede descartar. */}
        {esLicitacionActiva(lic.estado) && avisoPorObjeto(lic.objeto) && (
          <p className="mt-2 px-2 py-1 rounded text-xs bg-amber-50 text-amber-800
                        border border-amber-200">
            ⚠ {avisoPorObjeto(lic.objeto)}
          </p>
        )}
        {/* EL CARTEL DE RE-PUBLICACIÓN, enlazado al documento anterior. No es
            una alarma: es el dato de que la entidad ya había publicado esto y
            de dónde viene. Queda siempre —también si el proceso ya se
            descartó— porque es historia del nacimiento. */}
        {lic.republicacion && (
          <p className="mt-2 px-2 py-1 rounded text-xs bg-amber-50 text-amber-800
                        border border-amber-200">
            ⚠ {lic.republicacion.texto}.{' '}
            <Link to={`/licitaciones/${lic.republicacion.de}`}
              className="underline hover:no-underline">Ver el anterior</Link>
          </p>
        )}
        {/* ── LO QUE LA FUENTE CAMBIÓ (27-dic-2026) ──
            Hechos de SECOP sobre un proceso que ya es de alguien: la entidad
            canceló, el cierre se movió por adenda. El panel NO decide por
            nadie —no cierra, no descarta, no mueve el estado—: pone el hecho
            al lado de la decisión y la deja en pie hasta que una persona lo dé
            por visto, con su nombre y la fecha. */}
        {(lic.avisos_fuente ?? []).map((a, i) => (
          <p key={`${a.clase}-${a.visto_el}-${i}`}
            className={`mt-2 px-2 py-1 rounded text-xs border ${a.atendido_por == null
              ? 'bg-red-50 text-red-800 border-red-200'
              : 'bg-gray-50 text-gray-600 border-gray-200'}`}>
            {a.atendido_por == null ? '⚠ ' : '✓ '}{a.texto}
            {a.atendido_por == null
              ? puedeGestionar && user?.uid && (
                <button disabled={aplicando}
                  onClick={() => persistir(
                    patchAtenderAvisoFuente(lic, i, { uid: user.uid }, Timestamp.now()),
                    'Aviso dado por visto',
                  )}
                  className="ml-2 underline hover:no-underline disabled:opacity-50">
                  Dar por visto
                </button>
              )
              : <span className="ml-2 opacity-80">· visto por {a.atendido_por}</span>}
          </p>
        ))}
        {/* El estado de la fuente, cuando la detuvo. Va también en los que no
            son de nadie: es la respuesta a «¿y este proceso que estaba acá?». */}
        {fraseCanceladoEnSecop(lic) !== '' && (
          <p className="mt-2 text-xs text-gray-500">{fraseCanceladoEnSecop(lic)}</p>
        )}
        <p className="text-xs text-gray-500 mt-1">
          {lic.entidad.nombre || 'Entidad sin registrar'}
          {lic.entidad.orden ? ` · ${lic.entidad.orden}` : ''}
          {lic.entidad.ciudad ? ` · ${lic.entidad.ciudad}` : ''}
        </p>
        {llevaAlIngreso(lic.url_proceso) ? (
          situacionEnSecop(lic, hoy) === 'sin_duda'
            && <p className="text-xs text-gray-500">{TEXTO_PUBLICACION.sin_enlace}</p>
        ) : lic.url_proceso && (
          <a href={lic.url_proceso} target="_blank" rel="noreferrer"
            className="text-xs text-brand-700 hover:underline">Ver en SECOP ↗</a>
        )}
        {situacionEnSecop(lic, hoy) !== 'sin_duda' && (
          <>
            {situacionEnSecop(lic, hoy) === 'no_aparece' && (
              <p className="text-xs text-amber-900">{TEXTO_PUBLICACION.sin_abrir}</p>
            )}
            <MarcaPorConfirmar numero={lic.numero_proceso} ocupado={aplicando}
              onResponder={puedeGestionar && user?.uid ? r => void persistir(
                patchConfirmacionSecop(
                  r, { uid: user.uid, nombre: user.nombre }, Timestamp.now(),
                  isoEnBogota(new Date()), lic.id_secop),
                'Respuesta guardada') : undefined} />
          </>
        )}
        {respuesta && (
          <LineaConfirmacion respuesta={respuesta} fecha={fFecha(respuesta.en)} ocupado={aplicando}
            onDeshacer={sePuedeDeshacer(lic) && puedeGestionar && user?.uid ? () => void persistir(
              patchDeshacerConfirmacion(
                lic, { uid: user.uid, nombre: user.nombre }, Timestamp.now(),
                isoEnBogota(new Date())),
              'Respuesta deshecha') : undefined} />
        )}
      </header>

      {/* ── Pestañas: economía SOLO si la puede ver (ni placeholder si no) ── */}
      {veEconomia && (
        <div className="flex gap-1 border-b border-gray-200">
          {(['proceso', 'economia'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${
                tab === t ? 'border-brand-600 text-brand-700' : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}>
              {t === 'proceso' ? 'Proceso' : 'Economía'}
            </button>
          ))}
        </div>
      )}

      {veEconomia && tab === 'economia' ? (
        <EconomiaLicitacion licitacionId={lic.id} puedeEditar={puedeGestionar} />
      ) : (
        <div className="space-y-5">
          {/* ══ ANTES DE COMPROMETERSE ══ */}
          {/* No explica por qué no: dice qué mirar. Dos ítems, los dos con
              respuesta en el documento — el tercero que se consideró
              («cuántos manifestaron interés») se midió y NO EXISTE antes de
              decidir, y una lista con un ítem que nunca se llena enseña a
              ignorar la lista entera. */}
          {hayQueVerificar && (
            <section className="bg-amber-50 border border-amber-300 rounded-lg p-4 space-y-3">
              <h2 className="text-sm font-semibold text-amber-900">
                Antes de comprometerse, hay dos cosas que verificar
              </h2>
              <ul className="space-y-2 text-sm text-amber-900">
                <li className="flex gap-2">
                  <span aria-hidden>{lic.cronograma.sorteo ? '⚠' : '✓'}</span>
                  <span>
                    <strong>¿Tiene sorteo?</strong>{' '}
                    {lic.cronograma.sorteo
                      ? 'Sí. Presentarse no garantiza que te evalúen.'
                      : 'No hay fecha de sorteo anotada.'}
                  </span>
                </li>
                <li className="flex gap-2">
                  <span aria-hidden>{manifestacionCerrada(lic) ? '⚠' : '✓'}</span>
                  <span>
                    <strong>¿Sigue abierta la manifestación de interés?</strong>{' '}
                    {manifestacionCerrada(lic)
                      ? 'No: el proceso ya pasó a la fase de oferta. Si NEG no manifestó, no se puede presentar.'
                      : faltaFechaManifestacion(lic)
                        ? 'Falta anotar la fecha límite — está en el pliego, no en los datos del SECOP.'
                        : 'Sí, por lo que se sabe hasta ahora.'}
                  </span>
                </li>
              </ul>
              <p className="text-xs text-amber-900/80">
                Esto no bloquea nada. Es amarillo porque hay algo que mirar, no
                porque haya algo que impida.
              </p>
            </section>
          )}

          {manifSinConfirmar && (
            <section className="bg-amber-50 border border-amber-300 rounded-lg p-4 space-y-2">
              <h2 className="text-sm font-semibold text-amber-900">
                {`Manifestación ${fFecha(lic.cronograma.manifestacion)}, ${LEIDA_POR_EL_BUSCADOR}`}
              </h2>
              {puedeGestionar && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-xs text-amber-900">
                    <span className="block mb-1 font-medium">Fecha límite (del portal)</span>
                    <input
                      type="date" value={fechaManif}
                      onChange={e => setFechaManif(e.target.value)}
                      className="border border-amber-300 rounded px-2 py-1.5 text-sm bg-white"
                    />
                  </label>
                  <button
                    disabled={aplicando || fechaManif === ''}
                    onClick={() => void registrarManifestacion()}
                    className="text-sm px-3 py-1.5 rounded bg-brand-600 text-white disabled:opacity-50"
                  >
                    Confirmar fecha
                  </button>
                </div>
              )}
            </section>
          )}

          {/* ══ v1.2 · LA COMPUERTA DE LA MANIFESTACIÓN ══
              No es un bloqueo moral: falta un DATO, y sin él el aviso de la
              ventana fatal mide contra el cierre, que da más tiempo del que
              hay. Por eso ofrece las DOS salidas en el mismo lugar — registrar
              o descartar con motivo. Una pantalla que exige un dato y no deja
              salir es una trampa. */}
          {pideFechaManif && (
            <section className="bg-amber-50 border border-amber-300 rounded-lg p-4 space-y-3">
              <h2 className="text-sm font-semibold text-amber-900">
                Falta la fecha límite de manifestación de interés
              </h2>
              <p className="text-sm text-amber-900">{TEXTO_MANIFESTACION.compuerta_titulo}</p>
              <p className="text-xs text-amber-900/80">
                {TEXTO_MANIFESTACION.tooltip_sin_confirmar}
              </p>
              {puedeGestionar && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-xs text-amber-900">
                    <span className="block mb-1 font-medium">Fecha límite (del portal)</span>
                    <input
                      type="date" value={fechaManif}
                      onChange={e => setFechaManif(e.target.value)}
                      className="border border-amber-300 rounded px-2 py-1.5 text-sm bg-white"
                    />
                  </label>
                  <button
                    disabled={aplicando || fechaManif === ''}
                    onClick={() => void registrarManifestacion()}
                    className="px-3 py-1.5 rounded bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium disabled:opacity-50">
                    {TEXTO_MANIFESTACION.compuerta_registrar}
                  </button>
                  <button
                    disabled={aplicando}
                    onClick={() => setModal('descartar')}
                    className="px-3 py-1.5 rounded border border-amber-400 text-amber-900 text-sm hover:bg-amber-100 disabled:opacity-50">
                    {TEXTO_MANIFESTACION.compuerta_descartar}
                  </button>
                </div>
              )}
            </section>
          )}

          {/* ══ v1.2 · REVISIÓN DE GERENCIA ══
              El único lugar del módulo que señala una omisión propia. Dos actos
              de dos personas: cualquiera del módulo explica qué pasó —quien lo
              trabajó suele ser quien sabe—, y solo gerencia la da por revisada.
              El texto habla del proceso, no de quién lo tenía. */}
          {situacionManif === 'revision_gerencia' && (
            <section className="bg-gray-50 border border-gray-300 rounded-lg p-4 space-y-3">
              <h2 className="text-sm font-semibold text-gray-800">
                {TEXTO_MANIFESTACION.seccion_revision}
              </h2>
              <p className="text-sm text-gray-700">{TEXTO_MANIFESTACION.subtitulo_revision}</p>
              {lic.revision_gerencia ? (
                <div className="bg-white border border-gray-200 rounded p-3 space-y-1">
                  <p className="text-sm text-gray-800">{lic.revision_gerencia.justificacion}</p>
                  <p className="text-xs text-gray-500">
                    Registrada el {fFecha(lic.revision_gerencia.en)}
                    {lic.revision_gerencia.revisada_por
                      ? ` · revisada el ${fFecha(lic.revision_gerencia.revisada_en)}`
                      : ' · pendiente de revisión de gerencia'}
                  </p>
                </div>
              ) : puedeGestionar ? (
                <div className="space-y-2">
                  <textarea
                    value={justificacion} rows={3}
                    onChange={e => setJustificacion(e.target.value)}
                    placeholder="Qué pasó con este proceso"
                    className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm"
                  />
                  <button
                    disabled={aplicando || justificacion.trim() === ''}
                    onClick={() => void guardarJustificacion()}
                    className="px-3 py-1.5 rounded border border-gray-400 text-gray-700 text-sm hover:bg-gray-100 disabled:opacity-50">
                    Guardar la justificación
                  </button>
                </div>
              ) : (
                <p className="text-xs text-gray-500">Sin justificación todavía.</p>
              )}
              {/* Marcar revisada exige las dos cosas, acá y en el patch
                  builder: que haya justificación y que sea gerencia. */}
              {puedeCerrarRevision
                && lic.revision_gerencia
                && lic.revision_gerencia.revisada_por == null && (
                <button
                  disabled={aplicando}
                  onClick={() => void marcarRevisada()}
                  className="px-3 py-1.5 rounded bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium disabled:opacity-50">
                  {TEXTO_MANIFESTACION.accion_revisada}
                </button>
              )}
            </section>
          )}

          {/* ══ EL ROJO INFORMADO ══ */}
          {rojoPorModalidad && (
            <section className="bg-red-50 border border-red-200 rounded-lg p-4 space-y-3">
              <h2 className="text-sm font-semibold text-red-800">
                NEG todavía no ha ganado en esta modalidad — puede ser una
                oportunidad para estrenarse. ¿La trabajamos?
              </h2>
              <p className="text-sm text-red-900">
                Es {MODALIDAD_LICITACION_LABEL[lic.modalidad].toLowerCase()}. El dato
                es ese y no se maquilla: no hay historial de adjudicaciones aquí.
                Lo que cambia es la lectura — «sin historial» no es «no podemos».
              </p>
              {definicion && (
                <p className="text-xs text-red-800/90">
                  <span className="font-medium">La regla, en corto:</span> {definicion}
                </p>
              )}
              {limitaciones ? (
                <div className="bg-white/70 border border-red-200 rounded p-3">
                  <p className="text-xs font-semibold text-red-800 mb-1">
                    Pero antes de descartarlo, algo que conviene saber:
                  </p>
                  <p className="text-xs text-red-900 leading-relaxed">{limitaciones}</p>
                </div>
              ) : null}
              {puedeGestionar && !lic.override_manual && (
                <button
                  onClick={() => setModal('override')}
                  className="px-3 py-1.5 rounded border border-red-400 text-red-800 text-sm font-medium hover:bg-red-100"
                >
                  Trabajarla
                </button>
              )}
            </section>
          )}        {lic.override_manual && (
            <section className="bg-orange-50 border border-orange-200 rounded-lg p-4">
              <h2 className="text-sm font-semibold text-orange-900">Decisión manual registrada</h2>
              <p className="text-sm text-orange-900 mt-1">{lic.override_manual.motivo}</p>
              <p className="text-xs text-orange-800/80 mt-1">
                Semáforo anterior: {lic.override_manual.semaforo_anterior} · por {lic.override_manual.por} ·{' '}
                {fFecha(lic.override_manual.en)}
              </p>
            </section>
          )}

          {/* ── Semáforo y ventana ── */}
          <section className="bg-white border border-gray-300 rounded-lg p-4 space-y-2">
            <h2 className="text-sm font-semibold text-gray-800">Semáforo y ventana</h2>
            <div className="flex flex-wrap gap-2 text-xs">
              {!esCotizacion && (
                <span className={`px-2 py-0.5 rounded font-semibold ${SEMAFORO_CHIP[lic.semaforo]}`}>
                  {lic.semaforo} · {lic.semaforo_version}
                </span>
              )}
              {!esCotizacion && lic.semaforo_motivos.map(m => (
                <span key={m} className="px-2 py-0.5 rounded bg-gray-100 text-gray-700">
                  {MOTIVO_SEMAFORO_LABEL[m]}
                </span>
              ))}
              {esCotizacion ? (
                <span className="text-gray-500">{PIDE_COTIZACION}</span>
              ) : lic.semaforo_motivos.length === 0 && (
                <span className="text-gray-500">sin banderas</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2 text-xs pt-1">
              {sinOfertas ? (
                <>
                  <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 border border-gray-300 font-medium">
                    {TEXTO_ALCANZABLE[sinOfertas]}
                  </span>
                  {pideVerificarSiContinua(cierreIsoDe(lic), hoy) && (
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                      {TEXTO_ALCANZABLE.verificar_continua}
                    </span>
                  )}
                </>
              ) : (
                <span className={`px-2 py-0.5 rounded ${
                  ventana.insuficiente ? 'bg-red-100 text-red-700 font-medium' : 'bg-gray-100 text-gray-600'
                }`}>
                  {ventana.insuficiente ? '⏱ ' : ''}{ventana.etiqueta}
                </span>
              )}
              {haySorteo && (
                <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                  🎲 {frasesSorteo(lic.manifestaciones, probabilidadSorteo(lic.manifestaciones))}
                </span>
              )}
            </div>
            {!sinOfertas && ventana.insuficiente && !ventana.vencida && (
              <p className="text-xs text-gray-500">
                Es una advertencia, no un bloqueo: el sistema no sabe cómo está tu semana.
              </p>
            )}
          </section>

          {/* ── Responsable (Cambio A) ──
              Se muestra SIEMPRE, también cuando no hay nadie: "sin asignar" es
              justo el estado que hay que ver para poder repartir. Y se lee de
              `tieneAsignacionFormal`, no de `responsable_uid`: en los
              históricos importados ese campo trae el uid de quien corrió la
              migración, y pintarlo como responsable sería afirmar un reparto
              que nunca ocurrió. */}
          <section className="bg-white border border-gray-300 rounded-lg p-4">
            {/* ── EL TÍTULO DICE LO QUE EL CAMPO SIGNIFICA (26-dic-2026) ──────
                «Responsable» a secas se lee como reparto: si éste tiene
                responsable, los otros son de alguien más. En el área no es
                así —hoy todos los procesos son de Karen— y lo que la
                asignación marca es cuál va primero. */}
            <h2 className="text-sm font-semibold text-gray-800 mb-1">Prioridad</h2>
            <p className="text-xs text-gray-500 mb-3">
              Asignar un proceso es decir <strong>«éste va primero»</strong>, no
              repartir el trabajo.
            </p>
            {tieneAsignacionFormal(lic) ? (
              <p className="text-sm text-gray-800">
                <span className="font-medium">
                  Prioritario para {lic.responsable_nombre?.trim() || lic.responsable_uid}
                </span>
                <span className="block text-xs text-gray-500 mt-0.5">
                  Lo priorizó {lic.asignacion_registro?.por_nombre?.trim() || '—'}
                  {' · '}{fFecha(lic.asignacion_registro?.en)}
                </span>
              </p>
            ) : (
              <p className="text-sm text-gray-600">
                Sin prioridad asignada — <span className="text-gray-500">se trabaja
                igual que los demás, sin orden de preferencia.</span>
                {lic.responsable_uid !== '' && (
                  <span className="block text-xs text-gray-400 mt-0.5">
                    El proceso trae un uid anterior a esta función (alta manual o
                    importación de históricos), que no es una prioridad asignada.
                  </span>
                )}
              </p>
            )}

            {puedeAsignar && !esLicitacionTerminal(lic.estado) && (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="text-xs text-gray-600 min-w-0 max-w-full">
                  <span className="block mb-1">Dar prioridad a</span>
                  <select
                    value={asignadoUid}
                    onChange={e => setAsignadoUid(e.target.value)}
                    disabled={aplicando || personas.length === 0}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm
                               focus:outline-none focus:ring-2 focus:ring-brand-600/30
                               focus:border-brand-600 disabled:bg-gray-100"
                  >
                    <option value="">
                      {personas.length === 0 ? 'Cargando personas…' : 'Selecciona una persona'}
                    </option>
                    {personas.map(p => (
                      <option key={p.uid} value={p.uid}>
                        {p.uid === user?.uid ? `${p.nombre} (yo)` : `${p.nombre} (${p.email})`}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  disabled={aplicando || asignadoUid === ''}
                  onClick={() => void asignar()}
                  className="px-3 py-1.5 rounded-lg text-sm font-medium bg-brand-600 text-white
                             hover:bg-brand-700 disabled:opacity-50"
                >
                  {tieneAsignacionFormal(lic) ? 'Cambiar prioridad' : 'Asignar prioridad'}
                </button>
              </div>
            )}
          </section>

          {/* ── Datos del proceso ── */}
          <section className="bg-white border border-gray-300 rounded-lg p-4">
            <h2 className="text-sm font-semibold text-gray-800 mb-3">Datos del proceso</h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <Dato k="Modalidad" v={MODALIDAD_LICITACION_LABEL[lic.modalidad]} />
              <Dato k="Presupuesto oficial" v={lic.presupuesto_oficial > 0 ? fmtMoney(lic.presupuesto_oficial) : '—'} />
              <Dato k="Lotes" v={String(lic.lotes)} />
              <Dato k="Origen" v={lic.origen} />
              <Dato k="ID SECOP" v={lic.id_secop ?? '—'} />
              <Dato k="UNSPSC" v={lic.categoria_unspsc ?? '—'} />
              <Dato k="Departamento" v={lic.entidad.departamento || '—'} />
              {/* Estado de la FUENTE (4-dic-2026). Se muestra al lado del
                  estado de NEG, no en su lugar: son dos hechos distintos y
                  los dos pueden ser ciertos a la vez. */}
              <Dato
                k="Estado en SECOP"
                v={lic.estado_fuente === undefined
                  ? 'no se sabe (documento anterior al 4-dic-2026)'
                  : lic.estado_fuente === null
                    ? 'el origen no lo trajo'
                    : lic.estado_fuente.replace(/_/g, ' ')}
              />
              <Dato k="NIT entidad" v={lic.entidad.nit || '—'} />
            </dl>
            {/* Aviso derivado al leer (27-dic-2026): no es el semáforo y no se
                guarda. Dice que PUEDE estar limitado; lo confirma el pliego. */}
            {avisarLimitacionMipyme({
              departamento: lic.entidad.departamento,
              presupuesto: lic.presupuesto_oficial,
              anio: anioDeHoy(),
            }) && (
              <p className="mt-3 px-2 py-1 rounded text-xs bg-amber-50 text-amber-800
                            border border-amber-200">
                ⚠ Puede estar limitado a mipymes de la zona: verifícalo en el pliego
              </p>
            )}
          </section>

          {/* ── Cronograma ── */}
          <section className="bg-white border border-gray-300 rounded-lg p-4">
            <h2 className="text-sm font-semibold text-gray-800 mb-3">Cronograma</h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <Dato k="Publicación" v={fFecha(lic.cronograma.publicacion)} />
              <Dato k="Manifestación" v={fFecha(lic.cronograma.manifestacion)} />
              <Dato k="Sorteo" v={lic.cronograma.sorteo ? fFecha(lic.cronograma.sorteo) : 'sin sorteo'} />
              <Dato k={sinOfertas ? TEXTO_ALCANZABLE.cierre_provisional : 'Cierre'}
                v={fFecha(lic.cronograma.cierre)} />
              <Dato k="Adjudicación" v={fFecha(lic.cronograma.adjudicacion)} />
            </dl>
            {(lic.correcciones_manifestacion?.length ?? 0) > 0 && (
              <ul className="mt-3 space-y-0.5 text-xs text-gray-500">
                {lic.correcciones_manifestacion?.map((c, i) => (
                  <li key={i}>
                    Manifestación corregida el {fFecha(c.en)} por {c.por_nombre || 'gerencia'}
                    {' · '}antes: {fFecha(c.anterior)}
                  </li>
                ))}
              </ul>
            )}
            {puedeCerrarRevision && lic.cronograma.manifestacion !== null && (
              corrigiendo === null ? (
                <button type="button" onClick={() => setCorrigiendo('')}
                  className="mt-3 text-xs text-brand-700 hover:underline">
                  Corregir la fecha de manifestación
                </button>
              ) : (
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="text-xs text-gray-700">
                    <span className="block mb-1 font-medium">Fecha correcta (del portal)</span>
                    <input type="date" value={corrigiendo}
                      onChange={e => setCorrigiendo(e.target.value)}
                      className="border border-gray-300 rounded px-2 py-1.5 text-sm" />
                  </label>
                  <button type="button" disabled={aplicando || corrigiendo === ''}
                    onClick={() => void corregirManifestacion(corrigiendo)}
                    className="px-3 py-1.5 rounded bg-brand-600 hover:bg-brand-700 text-white
                      text-sm font-medium disabled:opacity-50">
                    Guardar corrección
                  </button>
                  <button type="button" disabled={aplicando}
                    onClick={() => void corregirManifestacion('')}
                    className="text-xs text-gray-600 underline">
                    Quitar la fecha
                  </button>
                  <button type="button" onClick={() => setCorrigiendo(null)}
                    className="text-xs text-gray-600 underline">
                    Cancelar
                  </button>
                </div>
              )
            )}
          </section>

          {/* ── Resultado ── */}
          {(lic.oferta_neg !== null || lic.oferta_ganador !== null || lic.manifestaciones !== null) && (
            <section className="bg-white border border-gray-300 rounded-lg p-4">
              <h2 className="text-sm font-semibold text-gray-800 mb-3">Oferta y resultado</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                <Dato k="Oferta NEG" v={lic.oferta_neg !== null ? fmtMoney(lic.oferta_neg) : '—'} />
                <Dato k="% del oficial (NEG)" v={pctNeg(lic) !== null ? `${fmtNum(pctNeg(lic)!)} %` : '—'} />
                <Dato k="Oferta ganadora" v={lic.oferta_ganador !== null ? fmtMoney(lic.oferta_ganador) : '—'} />
                <Dato k="% del oficial (ganador)" v={pctGanador(lic) !== null ? `${fmtNum(pctGanador(lic)!)} %` : '—'} />
                <Dato k="Ganador" v={lic.ganador?.nombre ?? '—'} />
                <Dato k="Manifestaciones" v={lic.manifestaciones !== null ? String(lic.manifestaciones) : '—'} />
                <Dato k="Ofertas recibidas" v={lic.ofertas_recibidas !== null ? String(lic.ofertas_recibidas) : '—'} />
              </dl>
            </section>
          )}

          {lic.estado === 'descartada' && lic.motivo_descarte && (
            <section className="bg-gray-50 border border-gray-300 rounded-lg p-4">
              <h2 className="text-sm font-semibold text-gray-800">Descartada</h2>
              <p className="text-sm text-gray-700 mt-1">
                {MOTIVO_DESCARTE_LABEL[lic.motivo_descarte]}
              </p>
              {/* La explicación en palabras, si alguien la escribió. Es
                  justamente para este momento: alguien abrió el proceso y se
                  está preguntando por qué no se trabajó. */}
              {lic.nota_descarte != null && lic.nota_descarte.trim() !== '' && (
                <p className="text-sm text-gray-600 mt-2 whitespace-pre-line border-l-2 border-gray-300 pl-2.5">
                  {lic.nota_descarte}
                </p>
              )}
              {lic.consecutivo && (
                <p className="text-xs text-gray-500 mt-1">
                  Conserva su consecutivo {lic.consecutivo}: el número ya se había quemado.
                </p>
              )}
            </section>
          )}

          {/* ── Adjuntos ── */}
          <AdjuntosLicitacion licitacionId={lic.id} puedeSubir={puedeGestionar} />

          {/* ── Checklist del pliego (A.2b) ── */}
          <ChecklistRequisitos
            rol={user?.rol}
            puedeGestionar={puedeGestionar}
            api={requisitosApi}
          />

          {/* ── Acciones ── */}
          {puedeGestionar && salidas.length > 0 && (
            <section className="bg-white border border-gray-300 rounded-lg p-4">
              <h2 className="text-sm font-semibold text-gray-800 mb-2">¿Qué sigue?</h2>
              <div className="flex flex-wrap gap-2">
                {salidas.map(destino => {
                  // v1.2 · La compuerta se aplica acá, sobre CADA destino, en
                  // vez de esconder los botones: el usuario ve a qué no puede
                  // llegar y por qué, y descartar nunca se bloquea.
                  const cm = compuertaManifestacion(lic, destino)
                  // ── REABRIR: su propio patch, no el de avanzar (27-dic-2026) ──
                  // `patchAvanzarLicitacion` RECHAZA por diseño cualquier
                  // movimiento desde `descartada` —la marcha atrás tiene su
                  // propio constructor, que además limpia el motivo y la nota
                  // del descarte—, así que este botón, que llamaba a `avanzar`,
                  // contestaba siempre «El movimiento no es válido desde este
                  // estado». La compuerta de manifestación no aplica: volver a
                  // evaluar no cuesta nada y por eso nunca se frena.
                  if (lic.estado === 'descartada') {
                    return (
                      <button key={destino} disabled={aplicando}
                        onClick={() => user?.uid && persistir(
                          patchReabrirLicitacion(lic, { uid: user.uid }, Timestamp.now()),
                          'Reabierta en evaluación',
                        )}
                        className="px-3 py-1.5 rounded border border-gray-400 text-gray-700 text-sm hover:bg-gray-50 disabled:opacity-50">
                        Reabrir en evaluación
                      </button>
                    )
                  }
                  if (destino === 'descartada') {
                    return (
                      <button key={destino} disabled={aplicando}
                        onClick={() => setModal('descartar')}
                        className="px-3 py-1.5 rounded border border-gray-400 text-gray-700 text-sm hover:bg-gray-50 disabled:opacity-50">
                        Descartar
                      </button>
                    )
                  }
                  if (destino === 'presentada') {
                    // Invariante 8: el botón se deshabilita con el MISMO
                    // predicado que el patch builder, y dice POR QUÉ. Antes
                    // el patch devolvía null y el usuario veía un toast
                    // genérico de "movimiento no válido", que no era cierto.
                    return (
                      <button key={destino} disabled={aplicando || bloqueo !== null || !cm.permite}
                        title={cm.permite ? bloqueo?.mensaje : cm.razon}
                        onClick={() => setModal('presentar')}
                        className="px-3 py-1.5 rounded bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium disabled:opacity-50">
                        Marcar presentada
                      </button>
                    )
                  }
                  if (destino === 'adjudicada' || destino === 'perdida') {
                    return (
                      <button key={destino} disabled={aplicando || !cm.permite}
                        title={cm.permite ? undefined : cm.razon}
                        onClick={() => { setDestinoResultado(destino); setModal('resultado') }}
                        className="px-3 py-1.5 rounded border border-gray-400 text-gray-700 text-sm hover:bg-gray-50 disabled:opacity-50">
                        {ESTADO_LICITACION_LABEL[destino]}
                      </button>
                    )
                  }
                  return (
                    <button key={destino} disabled={aplicando || !cm.permite}
                      title={cm.permite ? undefined : cm.razon}
                      onClick={() => avanzar(destino)}
                      className="px-3 py-1.5 rounded border border-gray-400 text-gray-700 text-sm hover:bg-gray-50 disabled:opacity-50">
                      {ESTADO_LICITACION_LABEL[destino]}
                    </button>
                  )
                })}
              </div>
              {lic.semaforo === 'rojo' && !lic.override_manual
                && (salidas.includes('en_preparacion') || salidas.includes('presentada')) && (
                <p className="text-xs text-red-700 mt-2">
                  En rojo, avanzar a preparación/presentación está frenado hasta que
                  quede escrito por qué se trabaja igual.
                </p>
              )}

              {/* ── Invariante 8: por qué no se puede presentar ──
                  El texto sale de `bloqueoPresentacion()`, la MISMA fuente
                  que evalúa el patch builder. Un botón gris sin explicación
                  obliga a adivinar; peor todavía era el toast genérico. */}
              {salidas.includes('presentada') && bloqueo && (
                <div className={`mt-2 rounded border px-3 py-2 text-xs ${
                  bloqueo.codigo === 'SIN_REQUISITOS'
                    ? 'border-gray-300 bg-gray-50 text-gray-600'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}>
                  {bloqueo.codigo === 'SIN_REQUISITOS' ? (
                    <>
                      <span className="font-semibold">
                        Presentar está bloqueado: este pliego todavía no tiene requisitos
                        capturados.
                      </span>{' '}
                      Captúralos en el checklist de arriba — puedes traer la plantilla del
                      pliego típico o agregarlos uno por uno. Presentarse sin nada
                      verificado es exactamente el escenario que este bloqueo evita.
                    </>
                  ) : (
                    <>
                      <span className="font-semibold">
                        {bloqueo.codigo === 'PENDIENTES'
                          ? 'Hay requisitos sin verificar.'
                          : 'Hay requisitos que no cumplen.'}
                      </span>{' '}
                      {bloqueo.mensaje}
                    </>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* ── Modales ── */}
      <ModalPresentar
        abierto={modal === 'presentar'} lic={lic}
        onCerrar={() => setModal(null)}
        onConfirmar={async datos => {
          if (!user?.uid) return
          const ok = await persistir(
            // `cumplimiento` es el MISMO objeto que evalúa el aviso y
            // deshabilita el botón (ver arriba). Hoy va vacío a propósito y
            // el gate objeta con `SIN_REQUISITOS`: el A.2 lo llena con los
            // requisitos reales y este call site no cambia.
            //
            // Pasar un requisito ficticio para "desbloquear" anularía el gate
            // que este bloque existe para crear.
            patchPresentarLicitacion(lic, { uid: user.uid }, Timestamp.now(), datos, cumplimiento),
            'Presentada — datos de competencia registrados',
          )
          if (ok) setModal(null)
        }}
      />
      <ModalResultado
        abierto={modal === 'resultado'} lic={lic} destino={destinoResultado}
        onCerrar={() => setModal(null)}
        onConfirmar={async datos => {
          if (!user?.uid) return
          const ok = await persistir(
            patchCerrarConResultado(lic, destinoResultado, { uid: user.uid }, Timestamp.now(), datos),
            ESTADO_LICITACION_LABEL[destinoResultado],
          )
          if (ok) setModal(null)
        }}
      />
      <ModalOverride
        abierto={modal === 'override'} lic={lic} limitaciones={limitaciones}
        onCerrar={() => setModal(null)}
        onConfirmar={async motivo => {
          if (!user?.uid) return
          const ok = await persistir(
            // El semáforo SIGUE en rojo: el override no lo blanquea, autoriza
            // avanzar con el rojo puesto (invariante 3 del 1.1).
            patchOverrideSemaforo(lic, { uid: user.uid }, Timestamp.now(), {
              semaforo: 'rojo', motivo,
            }),
            'Queda registrado por qué se trabaja en rojo',
          )
          if (ok) setModal(null)
        }}
      />
      {/* La pregunta del lexico solo tiene sentido si el lexico estuvo: el gate
          son los TERMINOS, no la procedencia (ver lexicoParticipo). */}
      <ModalDescartar
        abierto={modal === 'descartar'}
        lexicoParticipo={lexicoParticipo(lic.radar)}
        onCerrar={() => setModal(null)}
        onConfirmar={async (motivo, nota) => {
          if (!user?.uid) return
          const ok = await persistir(
            patchDescartarLicitacion(lic, { uid: user.uid }, Timestamp.now(), motivo, nota),
            'Descartada',
          )
          if (ok) { setModal(null); navigate('/licitaciones?seccion=descartadas') }
        }}
      />
    </div>
  )
}

function Dato({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-gray-500">{k}</dt>
      <dd className="text-gray-900">{v}</dd>
    </div>
  )
}

export { REFERENCIA_OFERTA, fueraDeBanda }
