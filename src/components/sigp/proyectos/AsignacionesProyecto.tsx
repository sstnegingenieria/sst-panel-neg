// P2-2 · SB3 — Asignaciones múltiples en la ficha del proyecto.
//
// Reemplaza a AsignacionContratista (singular). Muestra la subcolección con
// LECTURA DUAL (proyectos pre-migración se ven por síntesis en memoria), la
// COBERTURA del alcance (lo sin asignar SE VE, con su valor), el detector de
// DESINCRONIZACIÓN del resumen (condición 1: si el resumen del padre miente,
// se ve — jamás preferir una fuente en silencio) y el badge de REVISAR
// COBERTURA CON SU RAZÓN (condición de Giovanny: "margen implícito 94% —
// probablemente no cubre todo el alcance asignado"; un distintivo sin razón
// se ignora a la tercera vez).
//
// El selector de átomos muestra EL VALOR de cada actividad (condición: quien
// asigna ve cuánto CD pone en manos de cada contratista, no solo el nombre).
import { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  collection, getDocs, getDoc, doc, updateDoc, arrayUnion, deleteField, serverTimestamp, Timestamp, query, where,
} from 'firebase/firestore'
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { db, storage } from '../../../firebase/config'
import { useAuth } from '../../../contexts/AuthContext'
import { toast } from '../../shared/Toast'
import Modal from '../../shared/Modal'
import { fmtMoney, fmtMoneyO, fmtNum } from '../../../utils/sigp/formato'
import { importarModulo, ErrorVersionNueva } from '../../../utils/cargaPerezosa'
import {
  asignacionesDe, coberturaDe, detectarDesincronizacion, resumenAsignacionesDe,
  construirAsignacionMulti, construirAsignacionHistorica,
  patchCancelarAsignacion, patchAjustarAtomos, patchResolverSenal,
  patchDefinirPreliquidacion, patchAprobarPreliquidacion, patchGirarAnticipo,
  girosDe, girosVivosDe, anticipoTotalDe, hayAnticipoGirado,
  patchSolicitarAnticipo, patchDevolverSolicitudAnticipo, patchReenviarSolicitudAnticipo,
  patchGirarDesdeSolicitud, solicitudesAnticipoDe, solicitudAnticipoVivaDe,
  patchRegistrarPagoSaldo, patchCorregirPagoSaldo, pagosSaldoDe, diaBogota,
  totalPagadoSaldoDe, saldoPagadoDe, saldoRestanteDe,
  patchCorregirPreliquidacion, patchCorregirAnticipo, patchLiquidarAsignacion, patchAgregarReembolso, valorAlcanceDe,
  tipoDe, patchMarcarAdministracionDirecta, patchEstimarDirecta, patchCerrarDirecta,
  puenteLiquidadoContratista, elegirSingular, construirSingularDesde,
  margenImplicitoDe, requiereRevisionCobertura, UMBRAL_MARGEN_IMPLICITO_REVISAR_PCT,
  margenEnVivoDe,
  baseMargenDe, ETIQUETA_BASE_MARGEN, universoDe, atomosEfectivosDe, atomosHuerfanosDe, resumenAtomosPorGrupo,
  ESTADO_ASIG_LABEL, ESTADO_ASIG_COLOR, acordadoDe,
} from '../../../types/sigp/asignacion'
import type { AsignacionContratista, MedioPagoSaldo } from '../../../types/sigp/asignacion'
import { idVerificacion } from '../../../types/sigp/verificacionSst'
import type { VerificacionSst } from '../../../types/sigp/verificacionSst'
import { cargarAsignaciones, asegurarMigrado, crearAsignacion, escribirAsignacion } from '../../../utils/sigp/asignaciones'
import { autorDe, conAutor } from '../../../utils/sigp/autoria'
import { useNombresUsuarios } from '../../../hooks/sigp/useNombresUsuarios'
import { ID_TAREA_SENAL, patchCerrarTarea } from '../../../types/sigp/tarea'
import type { Tarea } from '../../../types/sigp/tarea'
import { MODALIDAD_CONTRATISTA_LABEL, MODALIDADES_CONTRATISTA, anticipoValorDe, sstGateAlDia, totalComprasReembolsos, claveItemAlcance, idxRiel, ESTADOS_PROYECTO, contratistaDesdeMargen } from '../../../types/sigp/proyecto'
import { sincronizarObraEspejo } from '../../../utils/sigp/obraEspejo'
import { modoAgrupacionDe, actividadesDe, subtotalesPorGrupo, GRUPO_OTROS_ID } from '../../../types/sigp/cotizacion'
import type { VersionCotizacion } from '../../../types/sigp/cotizacion'
import type { Proyecto, ModalidadContratista, RetencionLiquidacion, CompraReembolso } from '../../../types/sigp/proyecto'
import { aprobacionRequiereSalvedad, puedeLiquidarUI } from '../../../types/sigp/permisos'
import InputExpresion from '../cotizaciones/InputExpresion'
import EditorDesgloseFactura from './EditorDesgloseFactura'
import { derivarFactura, construirFactura, facturaDe, totalConIvaDe, MODALIDAD_FACTURA_CORTA } from '../../../types/sigp/desgloseFactura'
import type { ModalidadFactura, ComponentesFactura } from '../../../types/sigp/desgloseFactura'

interface Props {
  proyecto: Proyecto
  puedeGestionar: boolean
  /** Aprueba preliquidación / registra anticipo (gerencia titular + respaldo). */
  puedeAprobar: boolean
  reload: () => Promise<void>
}

/** Tramo de ejecución del PROYECTO (Hotfix B): la corrección de una
 *  preliquidación ahí es AJUSTE trazable, no reversión. Desde `facturado`
 *  es territorio administrativo. */
const ESTADOS_TRAMO_EJECUCION = new Set([
  'en_ejecucion', 'ejecutado', 'entregado_cliente', 'soporte_recibido', 'enviado_a_facturacion',
])

const fFecha = (t?: { toDate?: () => Date }) =>
  t?.toDate?.()?.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) ?? '—'

/** Parte E (30-oct): el margen EN VIVO donde se decide — devuelve la vista
 *  que el PR #104 dejó atrás al reconstruir las asignaciones, ahora exacta
 *  al peso (la venta es la de los átomos de ESTA asignación, #127).
 *  Advertencia, jamás bloqueo; la constancia la deja el builder. */
function PanelMargenVivo({ venta, costo, anterior }: { venta: number; costo: number; anterior?: { venta: number; costo: number } }) {
  // 13-nov (caso 058): el panel se pinta SIEMPRE — una pantalla que se
  // esconde cuando algo no cuadra es la que dejó a oscuras al que corregía.
  // Con costo aún vacío (0) muestra la venta y deja el margen en «—» sin
  // advertir: no hay nada registrado todavía que advertir.
  const sinCosto = !(costo > 0)
  const m = margenEnVivoDe(venta, costo)
  const ant = anterior ? margenEnVivoDe(anterior.venta, anterior.costo) : null
  const pct = m.margen_pct != null ? Math.round(m.margen_pct * 10) / 10 : null
  const pctA = ant?.margen_pct != null ? Math.round(ant.margen_pct * 10) / 10 : null
  // "pasó de 35% a −10%", no solo el número final — informar vs. advertir (30-oct)
  const venia = ant ? ` Venía del ${pctA != null ? `${fmtNum(pctA)} %` : '— (sin base)'}.` : ''
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
        <div><span className="text-gray-500 block">Venta de sus actividades</span><span className="font-mono font-semibold">{fmtMoney(m.venta)}</span></div>
        <div><span className="text-gray-500 block">Costo asignado</span><span className={`font-mono font-semibold ${sinCosto ? 'text-gray-400' : ''}`}>{sinCosto ? '—' : fmtMoney(m.costo)}</span></div>
        <div><span className="text-gray-500 block">Utilidad NEG</span><span className={`font-mono font-semibold ${sinCosto ? 'text-gray-400' : m.utilidad < 0 ? 'text-red-700' : 'text-brand-700'}`}>{sinCosto ? '—' : fmtMoney(m.utilidad)}</span></div>
        <div>
          <span className="text-gray-500 block">{ant ? 'Margen (antes → ahora)' : 'Margen'}</span>
          {ant && <span className="font-mono text-gray-400">{pctA != null ? `${fmtNum(pctA)} %` : '—'} → </span>}
          <span className={`font-mono font-semibold ${sinCosto ? 'text-gray-400' : m.negativo ? 'text-red-700' : m.implausible ? 'text-amber-700' : 'text-brand-700'}`}>{sinCosto ? '—' : pct != null ? `${fmtNum(pct)} %` : '—'}</span>
        </div>
      </div>
      {!sinCosto && m.negativo && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
          ⚠ <strong>Margen negativo</strong>: se asigna {fmtMoney(m.costo)} y al cliente se le cobran{' '}
          {fmtMoney(m.venta)} por esos mismos ítems.{venia} No se bloquea — puede haber razón — pero
          queda constancia en el historial de que se registró sabiéndolo.
        </p>
      )}
      {!sinCosto && !m.negativo && m.implausible && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
          ⚠ Margen del {fmtNum(pct!)} % — sobre el umbral de implausibilidad
          ({UMBRAL_MARGEN_IMPLICITO_REVISAR_PCT} %).{venia} Probablemente este costo no cubre todo el
          alcance asignado. Revisá las actividades asignadas (✂) antes de registrar.
        </p>
      )}
    </div>
  )
}

export default function AsignacionesProyecto({ proyecto, puedeGestionar, puedeAprobar, reload }: Props) {
  const { user } = useAuth()
  // 19-oct: la línea de tiempo de la asignación dice QUIÉN (agregado 2 del
  // OK — aquí se decide a quién se le da trabajo y por cuánto).
  const nombres = useNombresUsuarios()
  const [histAbierto, setHistAbierto] = useState<Record<string, boolean>>({})
  const alcance = proyecto.snapshot.alcance ?? []
  // 13-nov (caso PRY-2026-058): UNA SOLA forma de alimentar la venta de los
  // átomos en TODOS los caminos — el snapshot COMPLETO, que trae
  // `items_alcance`. Pasar solo el array de grupos hacía venta=0 para
  // asignaciones de nivel ítem (los uuid no matchean claves de grupo) y la
  // palanca de % derivaba $0 y lo escribía.
  const ventaAtomosDe = (a: Pick<AsignacionContratista, 'atomos' | 'atomos_nivel'>) =>
    valorAlcanceDe(a.atomos, proyecto.snapshot, a.atomos_nivel)
  const materialesDe = (a: Pick<AsignacionContratista, 'modalidad' | 'valor_materiales'>) =>
    a.modalidad === 'solo_mano_obra' ? (a.valor_materiales ?? 0) : 0
  const [subdocs, setSubdocs] = useState<AsignacionContratista[]>([])
  const [cargado, setCargado] = useState(false)
  const [aplicando, setAplicando] = useState(false)

  const load = useCallback(async () => {
    try { setSubdocs(await cargarAsignaciones(proyecto.id)) }
    catch { toast('Error al cargar las asignaciones', 'error') }
    finally { setCargado(true) }
  }, [proyecto.id])
  useEffect(() => { load() }, [load])

  // LECTURA DUAL — el único punto de consumo.
  const asigs = asignacionesDe(proyecto, subdocs)
  const universo = universoDe(proyecto.snapshot)
  const cobertura = coberturaDe(proyecto.snapshot, asigs)
  // Condición 1: la subcolección es el detector natural del resumen.
  const desinc = subdocs.length > 0
    ? detectarDesincronizacion(proyecto.resumen_asignaciones, subdocs, proyecto.snapshot)
    : []

  const recargarTodo = async () => {
    await load(); await reload()
    // Paquete GI · C1 — la obra-espejo lleva contratistas[] en plural: tras
    // cualquier mutación de asignaciones se refresca (fire-and-forget, solo
    // cuando la obra puede existir; el sync es no-fatal por contrato).
    if (ESTADOS_TRAMO_EJECUCION.has(proyecto.estado) || idxRiel(proyecto.estado) >= ESTADOS_PROYECTO.indexOf('facturado')) {
      void sincronizarObraEspejo(proyecto)
    }
  }

  // Deep-link de la cola de señales (29-sep): `?senal=1` hace scroll a esta
  // sección y RESALTA las asignaciones señaladas (patrón ?oc=crear; el param
  // se consume para que un F5 no re-dispare).
  const seccionRef = useRef<HTMLDivElement>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const [resaltarSenales, setResaltarSenales] = useState(false)
  const senalParamRef = useRef(false)
  useEffect(() => {
    if (senalParamRef.current || searchParams.get('senal') !== '1') return
    senalParamRef.current = true
    setResaltarSenales(true)
    seccionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    const next = new URLSearchParams(searchParams)
    next.delete('senal')
    setSearchParams(next, { replace: true })
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Reparar resumen (cuando el detector encontró discrepancias) ──
  const repararResumen = async () => {
    setAplicando(true)
    try {
      await updateDoc(doc(db, 'proyectos', proyecto.id), {
        resumen_asignaciones: resumenAsignacionesDe(subdocs, proyecto.snapshot),
        fecha_actualizacion: Timestamp.now(),
      })
      toast('Resumen recalculado desde la subcolección')
      await recargarTodo()
    } catch { toast('Error al reparar el resumen', 'error') } finally { setAplicando(false) }
  }

  // ═══════════════════════════ Asignar (multi) ═══════════════════════════
  const [formOpen, setFormOpen] = useState(false)
  const [contratistas, setContratistas] = useState<{ id: string; nombre: string; nit?: string; cedula?: string; estado: string }[]>([])
  const [contratistaId, setContratistaId] = useState('')
  const [atomosSel, setAtomosSel] = useState<Set<string>>(new Set())
  const [modalidad, setModalidad] = useState<ModalidadContratista>('todo_costo')
  const [materiales, setMateriales] = useState<number | undefined>(undefined)
  const [nota, setNota] = useState('')
  // P2-4: administración directa = SIN ciclo de pago (la identidad la lleva
  // el contratista real — para personal propio, el registro de NEG).
  const [esDirectaNueva, setEsDirectaNueva] = useState(false)
  // Registro histórico retroactivo (decisión Giovanny 03-sep): pago que ya
  // ocurrió por fuera del panel — valores cargados + motivo, sin simular flujo.
  const [esHistorica, setEsHistorica] = useState(false)
  const [valorPagado, setValorPagado] = useState<number | undefined>(undefined)
  const [motivoHistorico, setMotivoHistorico] = useState('')

  const abrirAsignar = async () => {
    setContratistaId(''); setAtomosSel(new Set()); setModalidad('todo_costo'); setMateriales(undefined); setNota('')
    setEsDirectaNueva(false)
    // Condición 03-sep: el registro histórico es DECLARACIÓN DE GERENCIA —
    // gerencia sin gestión abre el modal DIRECTO en modo histórico (es lo
    // único que puede crear); las reglas lo exigen del lado del servidor.
    setEsHistorica(!puedeGestionar); setValorPagado(undefined); setMotivoHistorico('')
    setFormOpen(true)
    try {
      // TODOS los contratistas: el flujo normal filtra habilitados en el
      // selector; el registro histórico admite inactivos (hechos pasados —
      // el gate controla decisiones futuras).
      const snap = await getDocs(collection(db, 'contratistas'))
      setContratistas(snap.docs.map(d => ({ id: d.id, ...d.data() }) as { id: string; nombre: string; estado: string }))
    } catch { toast('Error al cargar contratistas', 'error') }
  }

  const cdSeleccionado = universo.unidades.filter(x => atomosSel.has(x.clave)).reduce((s, x) => s + x.valor, 0)

  const asignar = async () => {
    const c = contratistas.find(x => x.id === contratistaId)
    if (!c) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      // Migración lazy (decisión 2): el primer write económico migra el proyecto.
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const nuevo = esHistorica
        ? construirAsignacionHistorica(
            c, [...atomosSel], modalidad, materiales, valorPagado ?? 0, motivoHistorico,
            alcance, vigentes, user?.uid ?? '', ahora)
        : construirAsignacionMulti(
            c, [...atomosSel], esDirectaNueva ? 'todo_costo' : modalidad,
            esDirectaNueva ? undefined : materiales, proyecto.snapshot, vigentes, user?.uid ?? '', ahora, nota,
            esDirectaNueva ? 'administracion_directa' : undefined)
      // 19-oct: el historial del alta es 100% fresco — se denormaliza el
      // nombre en todas sus entradas (conAutor solo toca las del uid propio).
      await crearAsignacion(proyecto.id, proyecto.snapshot,
        { ...nuevo, historial: nuevo.historial.map(h => conAutor(h, user?.uid, user?.nombre)) }, vigentes)
      // Transición del proyecto (máquina actual, sin cambios hasta el switch)
      // + 21-sep (3b/3c — RESTAURACIÓN deliberada, no diseño final): la
      // primera asignación NO histórica fija el campo SINGULAR del padre,
      // como antes de P2-2 — de él viven la obra espejo (contratista_id →
      // técnico vía CF), la proyección SST y los PDFs de bandeja. Con varios
      // contratistas el singular es el PRIMERO (limitación conocida — P2-3
      // decide el modelo multi con la sesión SST). Históricas no lo fijan.
      const patchPadre: Record<string, unknown> = {}
      if (proyecto.estado === 'creado') {
        patchPadre.estado = 'contratista_asignado'
        patchPadre.historial = arrayUnion({ de: 'creado', a: 'contratista_asignado', por: user?.uid ?? '', ...(user?.nombre ? { por_nombre: user.nombre } : {}), fecha: ahora, motivo: `Contratista asignado: ${c.nombre}` })
      }
      if (!esHistorica && !proyecto.asignacion) {
        patchPadre.asignacion = construirSingularDesde({ ...nuevo, id: 'pendiente' } as AsignacionContratista)
      }
      if (Object.keys(patchPadre).length > 0) {
        await updateDoc(doc(db, 'proyectos', proyecto.id), patchPadre)
      }
      toast(esHistorica
        ? `${c.nombre} registrado como HISTÓRICO — ${fmtMoney(valorPagado ?? 0)} entra al indicador sin simular el flujo`
        : `${c.nombre} asignado — ${atomosSel.size} actividad(es), CD ${fmtMoney(cdSeleccionado)}`)
      setFormOpen(false)
      await recargarTodo()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Error al asignar', 'error')
    } finally { setAplicando(false) }
  }

  // ═══════════════════════════ Cancelar ═══════════════════════════
  const [cancelarTarget, setCancelarTarget] = useState<AsignacionContratista | null>(null)
  const [cancelarMotivo, setCancelarMotivo] = useState('')

  const cancelar = async () => {
    if (!cancelarTarget) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(a => a.id === cancelarTarget.id) ?? cancelarTarget
      const r = patchCancelarAsignacion(target, cancelarMotivo, user?.uid ?? '', ahora)
      if (!r) { toast('No se puede cancelar esta asignación', 'error'); return }
      const trasPatch = vigentes.map(a => a.id === target.id
        ? { ...a, ...r.sub, historial: [...a.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : a)
      // 21-sep (3b, borde del cancelar — pedido Giovanny): si la cancelada es
      // la del SINGULAR del padre, se re-apunta a otra viva en el MISMO batch
      // (sin viva → se limpia: la próxima asignación lo vuelve a fijar). Sin
      // esto, la obra espejo nacería con el contratista equivocado y la CF
      // asignaría al técnico equivocado.
      let patchSingular: Record<string, unknown> | undefined
      if (proyecto.asignacion?.contratista_id === target.contratista_id) {
        const siguiente = elegirSingular(trasPatch, target.id)
        patchSingular = {
          asignacion: siguiente ? construirSingularDesde(siguiente) : deleteField(),
          historial: arrayUnion({
            de: proyecto.estado, a: proyecto.estado, por: user?.uid ?? '', ...(user?.nombre ? { por_nombre: user.nombre } : {}), fecha: ahora,
            motivo: siguiente
              ? `Contratista principal re-apuntado a ${siguiente.contratista_nombre} (la asignación de ${target.contratista_nombre} se canceló)`
              : `Contratista principal retirado (se canceló ${target.contratista_nombre} y no queda otra asignación viva)`,
          }),
        }
      }
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch, patchSingular)
      toast(r.incurrido.total > 0
        ? `Cancelada — queda PENDIENTE de liquidar lo incurrido (${fmtMoney(r.incurrido.total)})`
        : 'Cancelada — sin plata afuera, sus actividades quedan libres')
      setCancelarTarget(null); setCancelarMotivo('')
      await recargarTodo()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Error al cancelar', 'error')
    } finally { setAplicando(false) }
  }

  // ═══════════════════════════ Ajustar átomos ═══════════════════════════
  const [ajustarTarget, setAjustarTarget] = useState<AsignacionContratista | null>(null)
  const [ajustarSel, setAjustarSel] = useState<Set<string>>(new Set())
  const [ajustarMotivo, setAjustarMotivo] = useState('')
  // 29-sep — "el ítem bloqueado dice QUÉ HACER": el enlace «quitárselo» de la
  // fila bloqueada salta al ajuste del dueño con este ítem RESALTADO.
  const [itemResaltado, setItemResaltado] = useState<string | null>(null)
  // 29-sep (caso Triara): el valor acordado se REVISA en el mismo acto —
  // obligatorio cuando hay preliquidación, con el anterior a la vista.
  const [ajustarValor, setAjustarValor] = useState<number | undefined>(undefined)
  // 08-nov (caso PRY-2026-058): átomos de una versión ANTERIOR del alcance —
  // se listan APARTE (patrón corte de obra), jamás dentro de la selección
  // (preseleccionados e invisibles bloqueaban el ajuste con un uuid).
  const [ajustarHuerfanos, setAjustarHuerfanos] = useState<string[]>([])
  const [huerfanoEtiquetas, setHuerfanoEtiquetas] = useState<Record<string, string>>({})

  const abrirAjustar = (a: AsignacionContratista) => {
    setItemResaltado(null)
    setAjustarTarget(a)
    const huerfanos = atomosHuerfanosDe(a, proyecto.snapshot)
    setAjustarHuerfanos(huerfanos)
    setHuerfanoEtiquetas({})
    // Siembra en el UNIVERSO vigente: una asignación de nivel grupo en un
    // proyecto con ítems se abre con SUS ÍTEMS expandidos — quitar uno es
    // exactamente el caso "partir el grupo vivo". Los huérfanos quedan FUERA
    // de la selección: aplicar el ajuste los suelta.
    const h = new Set(huerfanos)
    setAjustarSel(new Set(atomosEfectivosDe(a, proyecto.snapshot).filter(at => !h.has(at))))
    setAjustarMotivo('')
    setAjustarValor(a.preliquidacion?.valor_contratista)
    // Best-effort: el NOMBRE del huérfano vive en la versión de cotización
    // donde existió — se busca hacia atrás desde la anterior a la vigente.
    // Si falla, el modal dice cuántos son y de qué versión venían, no un uuid.
    if (huerfanos.length > 0 && proyecto.origen !== 'preventivo') {
      ;(async () => {
        try {
          const cotId = proyecto.cotizacion_id ?? proyecto.id
          const pendientes = new Set(huerfanos)
          const encontradas: Record<string, string> = {}
          for (let v = (proyecto.cotizacion_version ?? 1) - 1; v >= 1 && pendientes.size > 0; v--) {
            const snap = await getDoc(doc(db, 'cotizaciones', cotId, 'versiones', String(v)))
            const items = (snap.data()?.items ?? []) as { instancia_id?: string; codigo?: string; descripcion?: string }[]
            for (const it of items) {
              if (it.instancia_id && pendientes.has(it.instancia_id)) {
                const desc = (it.descripcion ?? '').trim()
                const corta = desc.length > 90 ? desc.slice(0, 90) + '…' : desc
                encontradas[it.instancia_id] = `${it.codigo ? `${it.codigo} — ` : ''}${corta || '(sin descripción)'} · venía de la v${v}`
                pendientes.delete(it.instancia_id)
              }
            }
          }
          if (Object.keys(encontradas).length > 0) setHuerfanoEtiquetas(encontradas)
        } catch { /* sin nombres: el conteo + versión bastan */ }
      })()
    }
  }
  const ajustar = async () => {
    if (!ajustarTarget) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(a => a.id === ajustarTarget.id) ?? ajustarTarget
      const r = patchAjustarAtomos(target, [...ajustarSel], proyecto.snapshot, vigentes, ajustarMotivo,
        user?.uid ?? '', ahora, ajustarValor, proyectoEnEjecucion)
      if (!r) { toast('Sin cambios que aplicar (¿falta confirmar el valor?)', 'error'); return }
      const trasPatch = vigentes.map(a => a.id === target.id
        ? { ...a, ...r.sub, ...(r.resuelveSenal ? { alcance_desactualizado: undefined } : {}), historial: [...a.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : a)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, ...(r.resuelveSenal ? { alcance_desactualizado: deleteField() } : {}), historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      toast('Actividades ajustadas — valor del contratista ' +
        (target.preliquidacion?.valor_contratista === ajustarValor ? 'confirmado' : 'actualizado') +
        (r.margen?.negativo ? ' · ⚠ margen NEGATIVO — constancia en el historial' : '') +
        (r.sobreGiro ? ' · ⚠ SOBRE-GIRO registrado (anticipo > valor)' : '') +
        (r.revierte ? ' · REVIERTE la aprobación (re-aprobar en Gerencia)' : '') +
        (proyectoEnEjecucion && target.preliquidacion?.aprobada_por ? ' · ajuste pendiente de reconocer en la liquidación' : ''))
      setAjustarTarget(null)
      setItemResaltado(null)
      await recargarTodo()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Error al ajustar', 'error')
    } finally { setAplicando(false) }
  }

  // ═══════════════════════════ Resolver señal ═══════════════════════════
  const [senalMotivo, setSenalMotivo] = useState<Record<string, string>>({})
  const resolverSenal = async (a: AsignacionContratista) => {
    const motivo = senalMotivo[a.id] ?? ''
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === a.id) ?? a
      // Agregado 2 (29-sep): el cierre CONGELA el monto del desfase en la traza.
      const r = patchResolverSenal(target, proyecto.snapshot, proyecto.snapshot.valor_venta,
        motivo, user?.uid ?? '', ahora)
      if (!r) return
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, alcance_desactualizado: undefined, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { alcance_desactualizado: deleteField(), historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      // Cierre de la tarea de señal (facturados) SI quien resuelve es su
      // responsable — si no, la tarea queda para que él verifique y cierre.
      try {
        const tRef = doc(db, 'tareas', ID_TAREA_SENAL(proyecto.id, target.id))
        const tSnap = await getDoc(tRef)
        if (tSnap.exists() && tSnap.data().asignada_a === user?.uid && tSnap.data().activa) {
          const patchT = patchCerrarTarea(tSnap.data() as Tarea, { uid: user?.uid ?? '', nombre: user?.nombre }, ahora,
            `Señal resuelta: confirmada sin cambios — ${motivo.trim()}${r.desfase != null ? ` (desfase descartado ${fmtMoney(Math.abs(r.desfase))})` : ''}`)
          if (patchT) await updateDoc(tRef, patchT as Record<string, unknown>)
        }
      } catch { /* la tarea es del responsable; sin permiso queda para su verificación */ }
      toast('Señal resuelta — confirmada sin cambios' +
        (r.desfase != null ? ` · desfase descartado ${fmtMoney(Math.abs(r.desfase))} (congelado en el historial)` : ''))
      await recargarTodo()
    } catch { toast('Error al resolver la señal', 'error') } finally { setAplicando(false) }
  }

  // ═══════════════ Economía POR ASIGNACIÓN (SB4 — v2: los económicos bajan
  // a la asignación; estas acciones NO mueven el estado del PROYECTO) ═══════
  const [definirTarget, setDefinirTarget] = useState<AsignacionContratista | null>(null)
  const [definirValor, setDefinirValor] = useState<number | undefined>(undefined)
  const [definirPct, setDefinirPct] = useState<number | undefined>(50)
  // 02-dic: desglose de factura — modalidad OBLIGATORIA sin default (una
  // preliquidación NUEVA abre sin modalidad; redefinir antes de aprobar
  // precarga SOLO la que el registro declara). En sin_iva el valor único es
  // `definirValor` (con su palanca de margen); en IVA/AIU, los componentes.
  const [definirModalidad, setDefinirModalidad] = useState<ModalidadFactura | undefined>(undefined)
  const [definirComps, setDefinirComps] = useState<ComponentesFactura>({})
  const definirComponentes: ComponentesFactura = definirModalidad === 'sin_iva' ? { valor_base: definirValor } : definirComps
  const definirFactura = construirFactura(definirModalidad, definirComponentes)
  const definirBase = derivarFactura(definirModalidad, definirComponentes).base_antes_iva

  const abrirDefinir = (a: AsignacionContratista) => {
    const pre = a.preliquidacion
    setDefinirValor(pre?.valor_contratista)
    setDefinirPct(pre?.anticipo_pct ?? 50)
    setDefinirModalidad(pre?.modalidad_factura)
    setDefinirComps(pre?.modalidad_factura ? facturaDe(pre).componentes : {})
    setDefinirTarget(a)
  }
  const definir = async () => {
    if (!definirTarget || !definirFactura) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === definirTarget.id) ?? definirTarget
      const r = patchDefinirPreliquidacion(target,
        { modalidad_factura: definirModalidad, componentes: definirComponentes, anticipo_pct: definirPct ?? 50 },
        proyecto.snapshot, user?.uid ?? '', ahora)
      if (!r) { toast('La preliquidación solo se define antes de aprobar, con la modalidad de factura y su desglose completos', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      toast(`Preliquidación definida — ${fmtMoney(definirFactura.valor_contratista)} antes de IVA (${MODALIDAD_FACTURA_CORTA[definirFactura.modalidad_factura]}) · pendiente de aprobación de Gerencia Administrativa`
        + (r.margen.negativo ? ' · ⚠ margen NEGATIVO — constancia en el historial' : ''))
      setDefinirTarget(null)
      await recargarTodo()
    } catch (e) { toast(e instanceof Error ? e.message : 'Error al definir', 'error') } finally { setAplicando(false) }
  }

  const [aprobarTarget, setAprobarTarget] = useState<AsignacionContratista | null>(null)
  const [salvedad, setSalvedad] = useState('')
  const esRespaldo = aprobacionRequiereSalvedad(user?.rol)
  const aprobar = async () => {
    if (!aprobarTarget) return
    if (esRespaldo && !salvedad.trim()) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === aprobarTarget.id) ?? aprobarTarget
      const r = patchAprobarPreliquidacion(target, user?.uid ?? '', ahora,
        esRespaldo ? salvedad.trim() : undefined)
      if (!r) { toast('Solo se aprueba una preliquidación definida', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      toast(esRespaldo ? 'Aprobada como RESPALDO — salvedad registrada' : 'Preliquidación aprobada')
      setAprobarTarget(null); setSalvedad('')
      await recargarTodo()
    } catch { toast('Error al aprobar', 'error') } finally { setAplicando(false) }
  }

  const [girarTarget, setGirarTarget] = useState<AsignacionContratista | null>(null)
  const [girarValor, setGirarValor] = useState<number | undefined>(undefined)
  const [girarFecha, setGirarFecha] = useState('')
  const abrirGirar = (a: AsignacionContratista) => {
    const ant = a.preliquidacion ? anticipoValorDe(a.preliquidacion) : null
    setGirarValor(ant !== null ? Math.round(ant) : undefined)
    setGirarFecha(new Date().toISOString().slice(0, 10))
    setGirarTarget(a)
  }
  const girar = async () => {
    if (!girarTarget || !(girarValor !== undefined && girarValor > 0) || !girarFecha) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === girarTarget.id) ?? girarTarget
      const r = patchGirarAnticipo(target, {
        fecha: Timestamp.fromDate(new Date(`${girarFecha}T12:00:00`)),
        valor: girarValor, registrado_por: user?.uid ?? '',
        ...(user?.nombre ? { por_nombre: user.nombre } : {}),
      }, user?.uid ?? '', ahora)
      if (!r) { toast('El anticipo se registra sobre una preliquidación aprobada', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      toast(`Anticipo registrado — ${fmtMoney(girarValor)}`
        + (r.sobreAcordado ? ' · ⚠ quedó POR ENCIMA del valor acordado (registrado con las dos cifras a la vista)' : ''))
      setGirarTarget(null)
      await recargarTodo()
    } catch { toast('Error al registrar el anticipo', 'error') } finally { setAplicando(false) }
  }

  // ── 28-oct: giro ADICIONAL (anticipos múltiples — C1b: motivo y soporte
  //    de la insuficiencia obligatorios; el estado NO se mueve, el hito es
  //    el primer giro) ──
  // ── Parte D (31-oct): SOLICITUD de anticipo adicional — dos pasos, dos
  //    personas. El giro directo de un paso SALIÓ de la UI (D.2.4): como con
  //    la OC, el camino de dos pasos ES el camino. ──────────────────────────

  // PASO 1 — Proyectos solicita (o corrige y reenvía una devuelta)
  const [solTarget, setSolTarget] = useState<AsignacionContratista | null>(null)
  const [solMonto, setSolMonto] = useState<number | undefined>(undefined)
  const [solMotivo, setSolMotivo] = useState('')
  const [solSoporte, setSolSoporte] = useState<File | null>(null)
  const solReenvio = solTarget ? solicitudesAnticipoDe(solTarget)[solicitudAnticipoVivaDe(solTarget)]?.estado === 'devuelta' : false
  const abrirSolicitar = (a: AsignacionContratista) => {
    const viva = solicitudesAnticipoDe(a)[solicitudAnticipoVivaDe(a)]
    setSolMonto(viva?.estado === 'devuelta' ? viva.monto_propuesto : undefined)
    setSolMotivo(viva?.estado === 'devuelta' ? viva.motivo : '')
    setSolSoporte(null)
    setSolTarget(a)
  }
  const solicitar = async () => {
    const t = solTarget
    if (!t || !(solMonto !== undefined && solMonto > 0) || !solMotivo.trim() || !solSoporte) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === t.id) ?? t
      const nombre = `${Date.now()}-${solSoporte.name}`.replace(/[^\w.\-]/g, '_')
      const snap = await uploadBytes(ref(storage, `proyectos/${proyecto.id}/solicitudes_anticipo/${target.id}/${nombre}`), solSoporte)
      const datos = {
        monto_propuesto: solMonto, motivo: solMotivo.trim(),
        soporte_url: await getDownloadURL(snap.ref), soporte_nombre: solSoporte.name,
      }
      const r = solReenvio
        ? patchReenviarSolicitudAnticipo(target, datos, user?.uid ?? '', ahora, user?.nombre)
        : patchSolicitarAnticipo(target, datos, user?.uid ?? '', ahora, user?.nombre)
      if (!r) { toast('La solicitud exige anticipo vigente, monto, motivo y soporte del contratista — y una sola en vuelo', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      toast(`Solicitud ${solReenvio ? 'reenviada' : 'enviada'} — ${fmtMoney(solMonto)} · queda en evaluación de Gerencia Administrativa`)
      setSolTarget(null)
      await recargarTodo()
    } catch { toast('Error al registrar la solicitud', 'error') } finally { setAplicando(false) }
  }

  // PASO 2 — Gerencia EVALÚA: gira (fecha real + comprobante, maquinaria de
  // la Parte C) o devuelve con motivo. Nadie solicita y gira (builder).
  const [evalTarget, setEvalTarget] = useState<AsignacionContratista | null>(null)
  const [adicValor, setAdicValor] = useState<number | undefined>(undefined)
  const [adicFecha, setAdicFecha] = useState('')
  const [adicSoporte, setAdicSoporte] = useState<File | null>(null)
  const [devMotivo, setDevMotivo] = useState('')
  const abrirEvaluar = (a: AsignacionContratista) => {
    const viva = solicitudesAnticipoDe(a)[solicitudAnticipoVivaDe(a)]
    setAdicValor(viva?.monto_propuesto)
    setAdicFecha(new Date().toISOString().slice(0, 10))
    setAdicSoporte(null)
    setDevMotivo('')
    setEvalTarget(a)
  }
  const girarDesdeSol = async () => {
    const t = evalTarget
    if (!t || !(adicValor !== undefined && adicValor > 0) || !adicFecha || !adicSoporte) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === t.id) ?? t
      const nombre = `${Date.now()}-${adicSoporte.name}`.replace(/[^\w.\-]/g, '_')
      const snap = await uploadBytes(ref(storage, `proyectos/${proyecto.id}/anticipo/${nombre}`), adicSoporte)
      const r = patchGirarDesdeSolicitud(target, {
        fecha: Timestamp.fromDate(new Date(`${adicFecha}T12:00:00`)),
        valor: adicValor, registrado_por: user?.uid ?? '',
        ...(user?.nombre ? { por_nombre: user.nombre } : {}),
        evidencia_url: await getDownloadURL(snap.ref), evidencia_nombre: adicSoporte.name,
      }, user?.uid ?? '', ahora)
      if (!r) { toast('No se pudo girar: la solicitud debe estar en evaluación, con comprobante — y quien solicita no gira', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      toast(`Anticipo adicional girado desde la solicitud — ${fmtMoney(adicValor)} (giro ${r.numero}) · Σ girado ${fmtMoney(r.suma)}`
        + (r.sobreAcordado ? ' · ⚠ la suma supera el valor acordado' : ''))
      setEvalTarget(null)
      await recargarTodo()
    } catch { toast('Error al girar desde la solicitud', 'error') } finally { setAplicando(false) }
  }
  const devolverSol = async () => {
    const t = evalTarget
    if (!t || !devMotivo.trim()) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === t.id) ?? t
      const r = patchDevolverSolicitudAnticipo(target, devMotivo, user?.uid ?? '', ahora, user?.nombre)
      if (!r) { toast('Solo se devuelve una solicitud en evaluación, con motivo', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      toast('Solicitud devuelta con motivo — vuelve a quien la pidió, editable y reenviable')
      setEvalTarget(null)
      await recargarTodo()
    } catch { toast('Error al devolver la solicitud', 'error') } finally { setAplicando(false) }
  }

  // ── Parte B (28-oct): PAGOS del saldo sobre liquidadas — registrar /
  //    corregir / anular (solo gerencia; comprobante obligatorio B2) ──
  const [pagoTarget, setPagoTarget] = useState<AsignacionContratista | null>(null)
  const [pagoValor, setPagoValor] = useState<number | undefined>(undefined)
  const [pagoFecha, setPagoFecha] = useState('')
  const [pagoMedio, setPagoMedio] = useState<MedioPagoSaldo>('transferencia')
  const [pagoSoporte, setPagoSoporte] = useState<File | null>(null)
  const abrirPago = (a: AsignacionContratista) => {
    setPagoValor(Math.max(0, Math.round(saldoRestanteDe(a))) || undefined)
    // Hoy en hora de COLOMBIA (antes: día UTC — después de las 7 p. m. el
    // formulario proponía MAÑANA y el registro fallaba como "fecha futura").
    setPagoFecha(diaBogota(Date.now()))
    setPagoMedio('transferencia')
    setPagoSoporte(null)
    setPagoTarget(a)
  }
  const registrarPago = async () => {
    const t = pagoTarget
    if (!t || !(pagoValor !== undefined && pagoValor > 0) || !pagoFecha || !pagoSoporte) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === t.id) ?? t
      const nombre = `${Date.now()}-${pagoSoporte.name}`.replace(/[^\w.\-]/g, '_')
      const snap = await uploadBytes(ref(storage, `proyectos/${proyecto.id}/pagos_saldo/${target.id}/${nombre}`), pagoSoporte)
      const r = patchRegistrarPagoSaldo(target, {
        fecha_pago: pagoFecha,
        valor: pagoValor, medio: pagoMedio,
        comprobante_url: await getDownloadURL(snap.ref), comprobante_nombre: pagoSoporte.name,
      }, user?.uid ?? '', ahora, user?.nombre)
      if (!r) { toast('El pago se registra sobre una liquidación con saldo, con comprobante y sin fecha futura', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      // La hora de REGISTRO la sella el servidor (la regla exige == request.time).
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, [r.campoRegistro]: serverTimestamp(), historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      toast(`Pago del saldo registrado — ${fmtMoney(pagoValor)} · pagado ${fmtMoney(r.totalPagado)} de ${fmtMoney(t.liquidacion?.saldo_final ?? 0)}`
        + (r.completo ? ' · SALDO PAGADO ✓' : '') + (r.posterior ? ' · registrado después' : ''))
      setPagoTarget(null)
      await recargarTodo()
    } catch { toast('Error al registrar el pago del saldo', 'error') } finally { setAplicando(false) }
  }

  const [corrPagoTarget, setCorrPagoTarget] = useState<AsignacionContratista | null>(null)
  const [corrPagoIndice, setCorrPagoIndice] = useState<number | undefined>(undefined)
  const [corrPagoValor, setCorrPagoValor] = useState<number | undefined>(undefined)
  const [corrPagoAnular, setCorrPagoAnular] = useState(false)
  const [corrPagoMotivo, setCorrPagoMotivo] = useState('')
  const abrirCorregirPago = (a: AsignacionContratista) => {
    const pagos = pagosSaldoDe(a)
    const vivos = pagos.map((p, i) => (p.anulado ? -1 : i)).filter(i => i >= 0)
    const idx = vivos.length === 1 ? vivos[0] : undefined
    setCorrPagoIndice(idx)
    setCorrPagoValor(idx != null ? pagos[idx]?.valor : undefined)
    setCorrPagoAnular(false)
    setCorrPagoMotivo('')
    setCorrPagoTarget(a)
  }
  const guardarCorreccionPago = async () => {
    const target = corrPagoTarget
    if (!target) return
    const r = patchCorregirPagoSaldo(target,
      corrPagoAnular
        ? { anular: true, ...(corrPagoIndice != null ? { indice: corrPagoIndice } : {}) }
        : { valor: corrPagoValor, ...(corrPagoIndice != null ? { indice: corrPagoIndice } : {}) },
      corrPagoMotivo, user?.uid ?? '', Timestamp.now(), user?.nombre)
    if (!r) { toast('Corrección inválida — revisa el pago elegido, el valor y el motivo', 'error'); return }
    setAplicando(true)
    try {
      const tras = asigs.map(x => x.id === target.id ? { ...x, ...r.sub } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, tras)
      toast(r.anula ? 'Pago ANULADO — los demás pagos siguen vigentes' : 'Pago corregido')
      setCorrPagoTarget(null)
      await recargarTodo()
    } catch { toast('Error al corregir el pago', 'error') } finally { setAplicando(false) }
  }

  // ── 28-sep: corrección del ANTICIPO registrado (valor o anulación) ──
  // 28-oct: POR GIRO — con varios giros vivos la UI elige cuál (índice).
  const [corrAnticipoTarget, setCorrAnticipoTarget] = useState<AsignacionContratista | null>(null)
  const [corrAnticipoIndice, setCorrAnticipoIndice] = useState<number | undefined>(undefined)
  const [corrAnticipoValor, setCorrAnticipoValor] = useState<number | undefined>(undefined)
  const [corrAnticipoAnular, setCorrAnticipoAnular] = useState(false)
  const [corrAnticipoMotivo, setCorrAnticipoMotivo] = useState('')

  const abrirCorregirAnticipo = (a: AsignacionContratista) => {
    const giros = girosDe(a.preliquidacion)
    const vivos = giros.map((g, i) => (g.anulado ? -1 : i)).filter(i => i >= 0)
    const idx = vivos.length === 1 ? vivos[0] : undefined
    setCorrAnticipoIndice(idx)
    setCorrAnticipoValor(idx != null ? giros[idx]?.valor : undefined)
    setCorrAnticipoAnular(false)
    setCorrAnticipoMotivo('')
    setCorrAnticipoTarget(a)
  }

  const guardarCorreccionAnticipo = async () => {
    const target = corrAnticipoTarget
    if (!target) return
    const r = patchCorregirAnticipo(target,
      corrAnticipoAnular
        ? { anular: true, ...(corrAnticipoIndice != null ? { indice: corrAnticipoIndice } : {}) }
        : { valor: corrAnticipoValor, ...(corrAnticipoIndice != null ? { indice: corrAnticipoIndice } : {}) },
      corrAnticipoMotivo, user?.uid ?? '', Timestamp.now(), user?.nombre)
    if (!r) { toast('Corrección inválida — revisa el giro elegido, el valor y el motivo', 'error'); return }
    setAplicando(true)
    try {
      const tras = asigs.map(x => x.id === target.id ? { ...x, ...r.sub } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, tras)
      toast(r.anula
        ? (r.sub.estado === 'preliquidacion_aprobada'
            ? 'Giro ANULADO — sin giros vivos: la asignación vuelve a preliquidación aprobada'
            : 'Giro ANULADO — los demás giros siguen vigentes')
        : 'Anticipo corregido' + (r.sobreAcordado ? ' · ⚠ la suma supera el valor acordado' : ''))
      setCorrAnticipoTarget(null)
      await recargarTodo()
    } catch { toast('Error al corregir el anticipo', 'error') } finally { setAplicando(false) }
  }

  const [corregirTarget, setCorregirTarget] = useState<AsignacionContratista | null>(null)
  const [corregirValor, setCorregirValor] = useState<number | undefined>(undefined)
  const [corregirPct, setCorregirPct] = useState<number | undefined>(undefined)
  const [corregirMotivo, setCorregirMotivo] = useState('')
  // D4 (caso 058): checkbox CONSCIENTE con las cifras cuando hay plata girada
  // encima — cambiar el valor lo resetea (una confirmación vieja no autoriza
  // números nuevos, lección del wizard de LPU).
  const [corregirConfirmo, setCorregirConfirmo] = useState(false)
  const cambiarCorregirValor = (v?: number) => { setCorregirValor(v); setCorregirConfirmo(false) }
  // 02-dic: desglose de factura en la corrección. Un registro que DECLARA
  // modalidad la precarga; un histórico sin ella abre SIN modalidad — la
  // elección es explícita (sin default), y el antes/después queda en la traza.
  const [corregirModalidad, setCorregirModalidadRaw] = useState<ModalidadFactura | undefined>(undefined)
  const [corregirComps, setCorregirCompsRaw] = useState<ComponentesFactura>({})
  const setCorregirModalidad = (m: ModalidadFactura) => { setCorregirModalidadRaw(m); setCorregirConfirmo(false) }
  const setCorregirComps = (c: ComponentesFactura) => { setCorregirCompsRaw(c); setCorregirConfirmo(false) }
  const corregirComponentes: ComponentesFactura = corregirModalidad === 'sin_iva' ? { valor_base: corregirValor } : corregirComps
  const corregirFactura = construirFactura(corregirModalidad, corregirComponentes)
  const corregirDeriv = derivarFactura(corregirModalidad, corregirComponentes)
  const corregirGirado = corregirTarget?.preliquidacion && hayAnticipoGirado(corregirTarget.preliquidacion)
    ? anticipoTotalDe(corregirTarget.preliquidacion) : 0
  const corregirMargenNuevo = corregirTarget && corregirDeriv.base_antes_iva !== null && corregirDeriv.base_antes_iva > 0
    ? margenEnVivoDe(ventaAtomosDe(corregirTarget), corregirDeriv.base_antes_iva + materialesDe(corregirTarget)) : null
  // Lo girado se compara contra lo RECONOCIDO (total con IVA).
  const corregirReconocido = corregirDeriv.total_con_iva
  const corregirRequiereConfirmo = corregirGirado > 0 && corregirReconocido !== null && corregirReconocido > 0
    && (corregirReconocido < corregirGirado || !!corregirMargenNuevo?.implausible)
  const proyectoEnEjecucion = ESTADOS_TRAMO_EJECUCION.has(proyecto.estado)
  const abrirCorregir = (a: AsignacionContratista) => {
    const pre = a.preliquidacion
    setCorregirValor(pre?.valor_contratista)
    setCorregirModalidadRaw(pre?.modalidad_factura)
    setCorregirCompsRaw(pre?.modalidad_factura ? facturaDe(pre).componentes : {})
    setCorregirPct(a.preliquidacion?.anticipo_pct)
    setCorregirMotivo('')
    setCorregirConfirmo(false)
    setCorregirTarget(a)
  }
  const corregir = async () => {
    // D3 (caso 058): cero NUNCA — misma exigencia que definir (y el builder
    // también lo rechaza: tres capas).
    if (!corregirTarget || !corregirFactura || !corregirMotivo.trim()) return
    if (corregirRequiereConfirmo && !corregirConfirmo) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === corregirTarget.id) ?? corregirTarget
      const r = patchCorregirPreliquidacion(target, proyectoEnEjecucion,
        { modalidad_factura: corregirModalidad, componentes: corregirComponentes,
          anticipo_pct: corregirPct ?? target.preliquidacion?.anticipo_pct ?? 50 },
        corregirMotivo, user?.uid ?? '', ahora, proyecto.snapshot,
        corregirRequiereConfirmo && corregirConfirmo)
      if (!r) { toast('Sin cambios que corregir', 'error'); return }
      const patchSub: Record<string, unknown> = {
        ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)),
        ...(r.resuelveSenal ? { alcance_desactualizado: deleteField() } : {}),
      }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? {
            ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)],
            ...(r.resuelveSenal ? { alcance_desactualizado: undefined } : {}),
          } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id, patchSub, trasPatch)
      toast(r.revierte
        ? 'Corregida — REVIERTE la aprobación: requiere re-aprobación de Gerencia'
        : r.ajuste
          ? 'Corregida — AJUSTE en ejecución, pendiente de reconocer en la liquidación'
          : 'Preliquidación corregida')
      setCorregirTarget(null)
      await recargarTodo()
    } catch { toast('Error al corregir', 'error') } finally { setAplicando(false) }
  }

  // ═══════════════ PDF del contratista POR ASIGNACIÓN (los grupos del
  // alcance se FILTRAN a sus átomos; valores/anticipo/saldo de SU
  // preliquidación — jamás venta ni utilidad, igual que siempre) ═══════════
  const docContratista = async (a: AsignacionContratista) => {
    const pre = a.preliquidacion
    if (!pre) return
    setAplicando(true)
    try {
      const { cargarAssetsPdf, generarPdfPreliquidacion } = await importarModulo(() => import('../../../utils/sigp/preliquidacionPdf'))
      // Bloque átomo-ítem: con universo de ítems el filtro es POR CLAVE —
      // el PDF muestra EXACTAMENTE los ítems de esta asignación (un grupo
      // repartido entre dos contratistas produce dos PDFs disjuntos).
      const modoItem = universo.modo === 'item'
      const claves = new Set(atomosEfectivosDe(a, proyecto.snapshot))
      const atomos = new Set(a.atomos)
      const buckets = new Map<string, { nombre: string; items: { codigo?: string; descripcion: string; cantidad: number; unidad: string; observacion?: string }[] }>()
      if (proyecto.cotizacion_id) {
        const vSnap = await getDoc(doc(db, 'cotizaciones', proyecto.cotizacion_id, 'versiones', String(proyecto.cotizacion_version ?? 1)))
        if (!vSnap.exists()) throw new Error('versión de origen no encontrada')
        const version = vSnap.data() as VersionCotizacion
        const modo = modoAgrupacionDe(version)
        const actividades = actividadesDe(version)
        const nombres = new Map(subtotalesPorGrupo(version.items, modo, actividades).map(g => [g.grupo_id, g.grupo_nombre]))
        version.items.forEach((it, idx) => {
          const id = modo === 'actividad'
            ? (it.actividad_id && nombres.has(it.actividad_id) ? it.actividad_id : GRUPO_OTROS_ID)
            : (it.capitulo?.trim() || GRUPO_OTROS_ID)
          const nombre = nombres.get(id) ?? 'Otros'
          if (modoItem) {
            if (!claves.has(claveItemAlcance(it, idx))) return   // ítem de OTRA asignación — fuera
          } else if (!atomos.has(nombre)) return   // átomo de OTRA asignación — fuera
          if (!buckets.has(id)) buckets.set(id, { nombre, items: [] })
          const observacion = pre.observaciones?.[claveItemAlcance(it, idx)]
          buckets.get(id)!.items.push({
            ...(it.codigo ? { codigo: it.codigo } : {}),
            descripcion: it.descripcion, cantidad: it.cantidad, unidad: it.unidad,
            ...(observacion ? { observacion } : {}),
          })
        })
      } else {
        proyecto.snapshot.alcance?.forEach((g, idx) => {
          if (!atomos.has(g.grupo)) return
          const observacion = pre.observaciones?.[`idx:${idx}`]
          buckets.set(String(idx), {
            nombre: 'Alcance',
            items: [{ descripcion: g.grupo, cantidad: 1, unidad: 'glb', ...(observacion ? { observacion } : {}) }],
          })
        })
      }
      // 28-oct: el anticipo del documento es la SUMA de giros vivos; con giros
      // múltiples (o correcciones/anulaciones) el desglose SALE en el PDF (C3).
      const girosPdf = girosDe(pre)
      // 02-dic: los números salen de los DERIVADOS del desglose — lo
      // reconocido es el total con IVA (sin_iva/históricos: el valor de
      // siempre). El layout del PDF NO cambia en este PR.
      const reconocido = totalConIvaDe(pre)
      const anticipoPactado = anticipoValorDe(pre)
      if (reconocido === null || (!hayAnticipoGirado(pre) && anticipoPactado === null)) {
        toast('El desglose de factura de esta preliquidación está incompleto — corrígelo antes de generar el documento', 'error')
        return
      }
      const anticipoVal = hayAnticipoGirado(pre) ? anticipoTotalDe(pre) : anticipoPactado!
      const pdf = await generarPdfPreliquidacion({
        proyectoConsecutivo: proyecto.consecutivo,
        contratistaNombre: a.contratista_nombre,
        clienteNombre: proyecto.snapshot.cliente,
        asunto: proyecto.snapshot.asunto,
        fecha: new Date(),
        grupos: [...buckets.values()].filter(g => g.items.length > 0),
        valorContratista: reconocido,
        modalidad: a.modalidad,
        anticipoPct: pre.anticipo_pct,
        anticipoValor: anticipoVal,
        // saldo contra el GIRO real cuando existe (hecho consumado — Bloque 4)
        saldoValor: reconocido - anticipoVal,
        ...(girosPdf.length > 1 || girosPdf.some(g => g.anulado || (g.correcciones?.length ?? 0) > 0)
          ? {
              giros: girosPdf.map(g => ({
                fecha: g.fecha?.toDate?.()?.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) ?? '—',
                valor: g.valor,
                ...(g.motivo ? { motivo: g.motivo } : {}),
                ...(g.anulado ? { anulado: true } : {}),
                ...(g.correcciones?.length
                  ? { correcciones: g.correcciones.map(c => ({
                      fecha: c.fecha?.toDate?.()?.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) ?? '—',
                      de: c.valor_anterior, a: c.valor_nuevo, motivo: c.motivo,
                    })) }
                  : {}),
              })),
            }
          : {}),
      }, await cargarAssetsPdf())
      const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/pdf' }))
      const el = document.createElement('a')
      el.href = url
      el.download = `${proyecto.consecutivo} - Preliquidación ${a.contratista_nombre}.pdf`.replace(/[\\/:*?"<>|]/g, '')
      el.click()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch (e) {
      if (e instanceof ErrorVersionNueva) return   // el aviso accionable ya salió
      console.error('Error generando la preliquidación del contratista:', e)
      toast('No se pudo generar el documento', 'error')
    } finally { setAplicando(false) }
  }

  // ═══════════════ REEMBOLSO CON DUEÑO (17-sep — arreglo #2 del barrido):
  // la captura vive EN la asignación (el form del padre quedó solo-legacy).
  // El formulario abre TITULADO con el contratista — elegir mal exigiría
  // abrir la tarjeta equivocada con el nombre en frente (pedido Giovanny). ═══
  const [reembTarget, setReembTarget] = useState<AsignacionContratista | null>(null)
  const [reembConcepto, setReembConcepto] = useState('')
  const [reembValor, setReembValor] = useState<number | undefined>(undefined)
  const [reembSoporte, setReembSoporte] = useState<File | null>(null)
  const abrirReembolso = (a: AsignacionContratista) => {
    setReembConcepto(''); setReembValor(undefined); setReembSoporte(null); setReembTarget(a)
  }
  const agregarReembolso = async () => {
    if (!reembTarget || !reembConcepto.trim() || !reembValor || reembValor <= 0) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === reembTarget.id) ?? reembTarget
      let adjunto: Pick<CompraReembolso, 'soporte_url' | 'soporte_nombre'> = {}
      if (reembSoporte) {
        const nombre = `${Date.now()}-${reembSoporte.name}`.replace(/[^\w.\-]/g, '_')
        const snap = await uploadBytes(ref(storage, `proyectos/${proyecto.id}/compras/${nombre}`), reembSoporte)
        adjunto = { soporte_url: await getDownloadURL(snap.ref), soporte_nombre: reembSoporte.name }
      }
      const compra: CompraReembolso = {
        concepto: reembConcepto.trim(), valor: reembValor, registrado_por: user?.uid ?? '', fecha: ahora, ...adjunto,
      }
      const r = patchAgregarReembolso(target, compra)
      if (!r) { toast('Solo en asignaciones vivas de contratista (no liquidadas/canceladas/directas)', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      // Mismo batch sub + resumen: el reembolso entra al indicador al instante
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      toast(`Reembolso de ${target.contratista_nombre} registrado — ${fmtMoney(reembValor)} · se reconoce en SU liquidación`)
      setReembTarget(null)
      await recargarTodo()
    } catch { toast('Error al registrar el reembolso', 'error') } finally { setAplicando(false) }
  }

  // ═══════════════ PDF de LIQUIDACIÓN por asignación (17-sep — arreglo #4:
  // el entregable CM-FT-LQ-26 se perdió en el camino por-asignación; mismo
  // generador del 3b, DTO plano — cero cambios de layout). Directas no
  // generan documento: no hay pago a tercero que entregar. ═══════════════════
  const docLiquidacion = async (a: AsignacionContratista) => {
    const liq = a.liquidacion
    if (!liq) return
    setAplicando(true)
    try {
      const { cargarAssetsPdf, generarPdfLiquidacion } = await importarModulo(() => import('../../../utils/sigp/liquidacionPdf'))
      const atomos = new Set(a.atomos)
      const pdf = await generarPdfLiquidacion({
        proyectoConsecutivo: proyecto.consecutivo,
        contratistaNombre: a.contratista_nombre,
        clienteNombre: proyecto.snapshot.nombre_sitio
          ? `${proyecto.snapshot.cliente} — ${proyecto.snapshot.nombre_sitio}` : proyecto.snapshot.cliente,
        asunto: proyecto.snapshot.asunto,
        fecha: liq.fecha.toDate(),
        gruposAlcance: (proyecto.snapshot.alcance ?? [])
          .filter(g => atomos.has(g.grupo))
          .map(g => ({ nombre: g.grupo, items: g.items })),
        manoObra: liq.mano_obra,
        compras: liq.compras_reembolsos.map(c => ({ concepto: c.concepto, valor: c.valor })),
        retenciones: liq.retenciones,
        totalFinal: liq.total_final,
        anticipoGirado: liq.anticipo_girado,
        saldoFinal: liq.saldo_final,
        esIgual: liq.es_igual,
        diferencia: liq.diferencia,
        ajustesReconocidos: liq.ajustes_reconocidos,
        ...(liq.observaciones ? { observaciones: liq.observaciones } : {}),
        ...(liq.liquidacion_anticipada ? { anticipada: {
          justificacion: liq.justificacion_anticipada ?? '',
          acuerdoCon: liq.acuerdo_con ?? '—',
          acuerdoFecha: liq.acuerdo_fecha?.toDate() ?? liq.fecha.toDate(),
        } } : {}),
      }, await cargarAssetsPdf())
      const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/pdf' }))
      const el = document.createElement('a')
      el.href = url
      el.download = `${proyecto.consecutivo} - Liquidación ${a.contratista_nombre}.pdf`.replace(/[\\/:*?"<>|]/g, '')
      el.click()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch (e) {
      if (e instanceof ErrorVersionNueva) return   // el aviso accionable ya salió
      console.error('Error generando la liquidación del contratista:', e)
      toast('No se pudo generar el documento', 'error')
    } finally { setAplicando(false) }
  }

  // ═══════════════ P2-4: ADMINISTRACIÓN DIRECTA (sin ciclo de pago) ═════════
  // Sin aprobación POR DISEÑO (Giovanny 04-sep): no hay giro a terceros; el
  // control es la señal de implausibilidad + la traza del historial.
  const marcarDirecta = async (a: AsignacionContratista) => {
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === a.id) ?? a
      const r = patchMarcarAdministracionDirecta(target, user?.uid ?? '', ahora)
      if (!r) { toast('Solo se marca una asignación sin tipo, sin economía y en estado asignada', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch)
      toast('Marcada como administración directa — sin ciclo de pago')
      await recargarTodo()
    } catch { toast('Error al marcar', 'error') } finally { setAplicando(false) }
  }

  const [estimarTarget, setEstimarTarget] = useState<AsignacionContratista | null>(null)
  const [estimarCosto, setEstimarCosto] = useState<number | undefined>(undefined)
  const [estimarDias, setEstimarDias] = useState<number | undefined>(undefined)
  const [estimarMotivo, setEstimarMotivo] = useState('')
  const abrirEstimar = (a: AsignacionContratista) => {
    setEstimarCosto(a.preliquidacion?.valor_contratista)
    setEstimarDias(a.dias_equipo)
    setEstimarMotivo('')
    setEstimarTarget(a)
  }
  const estimar = async () => {
    if (!estimarTarget || !(estimarCosto !== undefined && estimarCosto > 0)) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === estimarTarget.id) ?? estimarTarget
      const r = patchEstimarDirecta(target, estimarCosto, estimarDias, proyecto.snapshot,
        user?.uid ?? '', ahora, estimarMotivo.trim() || undefined)
      if (!r) { toast('Re-estimar exige motivo (o la asignación no admite estimación)', 'error'); return }
      const patchSub: Record<string, unknown> = {
        ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)),
        ...(r.resuelveSenal ? { alcance_desactualizado: deleteField() } : {}),
      }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)],
            ...(r.resuelveSenal ? { alcance_desactualizado: undefined } : {}) } as AsignacionContratista : x)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id, patchSub, trasPatch)
      toast(`Costo propio estimado — ${fmtMoney(estimarCosto)}${r.resuelveSenal ? ' · señal de alcance resuelta' : ''}`)
      setEstimarTarget(null)
      await recargarTodo()
    } catch (e) { toast(e instanceof Error ? e.message : 'Error al estimar', 'error') } finally { setAplicando(false) }
  }

  const [cerrarDTarget, setCerrarDTarget] = useState<AsignacionContratista | null>(null)
  const [cerrarCostoReal, setCerrarCostoReal] = useState<number | undefined>(undefined)
  const [cerrarDiasReales, setCerrarDiasReales] = useState<number | undefined>(undefined)
  const [cerrarNota, setCerrarNota] = useState('')
  const cerrarDirecta = async () => {
    if (!cerrarDTarget || cerrarCostoReal === undefined || cerrarCostoReal < 0) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === cerrarDTarget.id) ?? cerrarDTarget
      const r = patchCerrarDirecta(target, cerrarCostoReal, cerrarDiasReales,
        cerrarNota.trim() || undefined, user?.uid ?? '', ahora)
      if (!r) { toast('Solo se cierra una administración directa estimada', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      // Puente materializado (07-sep): si el cierre de la directa deja TODO
      // liquidado y el ciclo administrativo ya llegó (pagado/facturado), el
      // padre transiciona en el mismo batch.
      const puente = puenteLiquidadoContratista(trasPatch, proyecto.estado)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch,
        puente ? {
          estado: 'liquidado_contratista',
          historial: arrayUnion({
            de: proyecto.estado, a: 'liquidado_contratista', por: user?.uid ?? '', fecha: ahora,
            motivo: 'Todas las asignaciones liquidadas — hito del proyecto (puente v2 materializado)',
          }),
        } : undefined)
      toast(`Cerrada — estimado ${fmtMoney(target.preliquidacion?.valor_contratista ?? 0)} · real ${fmtMoney(cerrarCostoReal)}`
        + (puente ? ' · TODAS liquidadas: el proyecto pasa a Por cerrar' : ''))
      setCerrarDTarget(null)
      await recargarTodo()
    } catch { toast('Error al cerrar', 'error') } finally { setAplicando(false) }
  }

  // ═══════════════ Liquidar POR ASIGNACIÓN (SB6 — B3b: el camino que nunca
  // ha corrido en prod; el builder valida los gates, la regla también) ═══════
  const puedeLiquidar = puedeLiquidarUI(user?.rol)
  const [liquidarTarget, setLiquidarTarget] = useState<AsignacionContratista | null>(null)
  const [gateSst, setGateSst] = useState<boolean | null>(null)

  // A.3 (28-oct) — gates POR CONTRATISTA para los chips de las tarjetas.
  // Carga best-effort: los roles sin lectura de la proyección (gestores) no
  // ven chips y la ficha jamás se rompe. Mapa cid → doc {pid}__{cid}.
  const [gatesContratista, setGatesContratista] = useState<Record<string, VerificacionSst> | null>(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const snap = await getDocs(query(collection(db, 'verificaciones_sst'), where('proyecto_id', '==', proyecto.id)))
        if (!vivo) return
        const mapa: Record<string, VerificacionSst> = {}
        for (const d of snap.docs) {
          if (!d.id.includes('__')) continue        // legacy {pid} congelado: fuera
          const v = d.data() as VerificacionSst
          mapa[v.contratista_id] = v
        }
        setGatesContratista(mapa)
      } catch { if (vivo) setGatesContratista(null) }
    })()
    return () => { vivo = false }
  }, [proyecto.id, proyecto.fecha_actualizacion])
  const [retenciones, setRetenciones] = useState<RetencionLiquidacion[]>([])
  const [retConcepto, setRetConcepto] = useState('')
  const [retValor, setRetValor] = useState<number | undefined>(undefined)
  const [obsLiq, setObsLiq] = useState('')
  const [justifAnticipada, setJustifAnticipada] = useState('')
  const [acuerdoCon, setAcuerdoCon] = useState('')
  const esAnticipada = proyecto.estado === 'facturado'

  const abrirLiquidar = async (a: AsignacionContratista) => {
    setRetenciones([]); setRetConcepto(''); setRetValor(undefined); setObsLiq('')
    setJustifAnticipada(''); setAcuerdoCon(''); setGateSst(null)
    setLiquidarTarget(a)
    try {
      // 28-oct (Parte A): el gate es POR CONTRATISTA — espejo exacto de la
      // regla: `{pid}__{contratista_id}` de la asignación que se liquida.
      // Sin doc = sin aval (la ausencia jamás se lee como aval).
      const snap = await getDoc(doc(db, 'verificaciones_sst', idVerificacion(proyecto.id, a.contratista_id)))
      setGateSst(snap.exists() ? sstGateAlDia(snap.data() as Parameters<typeof sstGateAlDia>[0]) : false)
    } catch { setGateSst(false) }
  }
  const liquidar = async () => {
    if (!liquidarTarget || gateSst !== true) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const vigentes = await asegurarMigrado(proyecto, subdocs)
      const target = vigentes.find(x => x.id === liquidarTarget.id) ?? liquidarTarget
      const r = patchLiquidarAsignacion(target, proyecto.estado, {
        retenciones,
        ...(obsLiq.trim() ? { observaciones: obsLiq.trim() } : {}),
        ...(esAnticipada ? {
          justificacion_anticipada: justifAnticipada, acuerdo_con: acuerdoCon, acuerdo_fecha: ahora,
        } : {}),
      }, gateSst, user?.uid ?? '', ahora)
      if (!r) { toast('La liquidación no procede en este estado (gates del builder)', 'error'); return }
      const trasPatch = vigentes.map(x => x.id === target.id
        ? { ...x, ...r.sub, historial: [...x.historial, conAutor(r.entradaHistorial, user?.uid, user?.nombre)] } as AsignacionContratista : x)
      // Puente materializado (07-sep): la ÚLTIMA liquidación transiciona el
      // padre en el MISMO batch — la bandeja "Por cerrar" y la proyección
      // SST lo heredan; la guarda del padre (gate al_dia) protege el batch.
      const puente = puenteLiquidadoContratista(trasPatch, proyecto.estado)
      await escribirAsignacion(proyecto.id, proyecto.snapshot, target.id,
        { ...r.sub, historial: arrayUnion(conAutor(r.entradaHistorial, user?.uid, user?.nombre)) }, trasPatch,
        puente ? {
          estado: 'liquidado_contratista',
          historial: arrayUnion({
            de: proyecto.estado, a: 'liquidado_contratista', por: user?.uid ?? '', fecha: ahora,
            motivo: 'Todas las asignaciones liquidadas — hito del proyecto (puente v2 materializado)',
          }),
        } : undefined)
      toast(`Liquidada — saldo ${fmtMoney(r.liquidacion.saldo_final)}`
        + (puente ? ' · TODAS liquidadas: el proyecto pasa a Por cerrar' : ''))
      setLiquidarTarget(null)
      await recargarTodo()
    } catch (e) { toast(e instanceof Error ? e.message : 'Error al liquidar', 'error') } finally { setAplicando(false) }
  }

  // Bloque átomo-ítem: en modo ÍTEM el selector es un árbol grupo → ítems con
  // casilla TRI-ESTADO por grupo (vacía / llena / parcial vía `indeterminate`)
  // — PURO atajo de interfaz: lo que se persiste son SIEMPRE las claves de
  // ítems, jamás "el grupo" (una sola granularidad, o la cobertura vuelve a
  // mentir). Marcar el grupo toma SOLO los disponibles; los tomados se ven
  // bloqueados con el nombre de quién los tiene. En modo grupo (proyectos
  // sin backfill) el selector de siempre, intacto.
  const selectorAtomos = (sel: Set<string>, setSel: (s: Set<string>) => void, exceptoId?: string) => {
    const otras = asigs.filter(a => a.id !== exceptoId)
    const tomadosPorOtras = new Set<string>()
    for (const a of otras) {
      if (a.estado === 'cancelada') continue
      for (const at of atomosEfectivosDe(a, proyecto.snapshot)) tomadosPorOtras.add(at)
    }
    const duenoDe = (clave: string) =>
      otras.find(a => a.estado !== 'cancelada' && atomosEfectivosDe(a, proyecto.snapshot).includes(clave))?.contratista_nombre

    if (universo.modo === 'grupo') {
      return (
        <div className="border border-gray-200 rounded-lg divide-y divide-gray-100">
          {alcance.map(g => {
            const ocupado = tomadosPorOtras.has(g.grupo)
            return (
              <label key={g.grupo}
                className={`flex items-center justify-between gap-2 px-3 py-2 text-sm ${ocupado ? 'opacity-50' : 'hover:bg-gray-50 cursor-pointer'}`}>
                <span className="flex items-center gap-2.5 min-w-0">
                  <input type="checkbox" className="accent-brand-700 flex-shrink-0" disabled={ocupado}
                    checked={sel.has(g.grupo)}
                    onChange={e => {
                      const s = new Set(sel)
                      if (e.target.checked) s.add(g.grupo); else s.delete(g.grupo)
                      setSel(s)
                    }} />
                  <span className="text-gray-700 truncate">{g.grupo}</span>
                  {ocupado && <span className="text-[11px] text-gray-400 flex-shrink-0">→ {duenoDe(g.grupo)}</span>}
                </span>
                {/* Condición: el VALOR de cada actividad al lado del nombre */}
                <span className="font-mono text-gray-600 flex-shrink-0">{fmtMoney(g.subtotal)}</span>
              </label>
            )
          })}
        </div>
      )
    }

    // ── modo ÍTEM ──
    const grupos = [...new Set(universo.unidades.map(x => x.grupo))]
    return (
      <div className="border border-gray-200 rounded-lg divide-y divide-gray-100">
        {grupos.map(grupo => {
          const items = universo.unidades.filter(x => x.grupo === grupo)
          const disponibles = items.filter(x => !tomadosPorOtras.has(x.clave))
          const marcados = items.filter(x => sel.has(x.clave))
          const llena = disponibles.length > 0 && marcados.length === disponibles.length
          const parcial = marcados.length > 0 && !llena
          // "grupo completo" = ESTA selección cubre todos los ítems del grupo
          const grupoCompleto = marcados.length === items.length
          return (
            <div key={grupo}>
              <label className="flex items-center justify-between gap-2 px-3 py-2 text-sm bg-gray-50 font-medium">
                <span className="flex items-center gap-2.5 min-w-0">
                  <input type="checkbox" className="accent-brand-700 flex-shrink-0"
                    disabled={disponibles.length === 0}
                    checked={llena}
                    ref={el => { if (el) el.indeterminate = parcial }}
                    onChange={e => {
                      const s = new Set(sel)
                      // marcar el grupo toma SOLO los disponibles; desmarcar
                      // suelta los propios (los de otros ni se tocan)
                      for (const x of disponibles) { if (e.target.checked) s.add(x.clave); else s.delete(x.clave) }
                      setSel(s)
                    }} />
                  <span className="text-gray-800 truncate">{grupo}</span>
                  {grupoCompleto
                    ? <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold flex-shrink-0">grupo completo</span>
                    : marcados.length > 0
                      ? <span className="text-[11px] text-gray-500 flex-shrink-0">{marcados.length} de {items.length}</span>
                      : null}
                </span>
                <span className="font-mono text-gray-600 flex-shrink-0">
                  {fmtMoney(items.reduce((s, x) => s + x.valor, 0))}
                </span>
              </label>
              {items.map(x => {
                const ocupado = tomadosPorOtras.has(x.clave)
                // "quitárselo": solo en el modal de CREAR (sin exceptoId), si
                // quien mira puede gestionar y la dueña aún es AJUSTABLE (una
                // liquidada/cancelada no se ajusta — ahí no hay salida corta).
                const duena = ocupado
                  ? otras.find(a => a.estado !== 'cancelada' && atomosEfectivosDe(a, proyecto.snapshot).includes(x.clave))
                  : undefined
                const ofreceQuitar = ocupado && !exceptoId && puedeGestionar
                  && duena && duena.estado !== 'liquidada'
                return (
                  <label key={x.clave}
                    className={`flex items-center justify-between gap-2 pl-8 pr-3 py-1.5 text-sm ${
                      x.clave === itemResaltado ? 'ring-2 ring-amber-400 rounded bg-amber-50/60' : ''} ${
                      ocupado ? 'opacity-60' : 'hover:bg-gray-50 cursor-pointer'}`}>
                    <span className="flex items-center gap-2.5 min-w-0">
                      <input type="checkbox" className="accent-brand-700 flex-shrink-0" disabled={ocupado}
                        checked={sel.has(x.clave)}
                        onChange={e => {
                          const s = new Set(sel)
                          if (e.target.checked) s.add(x.clave); else s.delete(x.clave)
                          setSel(s)
                        }} />
                      <span className="text-gray-700 truncate" title={x.titulo ?? x.etiqueta}>{x.etiqueta}</span>
                      {ocupado && <span className="text-[11px] text-gray-400 flex-shrink-0">→ {duenoDe(x.clave)}</span>}
                      {ofreceQuitar && (
                        <button type="button"
                          onClick={e => {
                            e.preventDefault()
                            // salto directo: cerrar este modal → abrir el AJUSTE
                            // del dueño con el ítem resaltado (misma pantalla
                            // donde se suelta y se confirma el valor).
                            setFormOpen(false)
                            abrirAjustar(duena!)
                            setItemResaltado(x.clave)
                          }}
                          className="text-[11px] text-brand-700 underline underline-offset-2 font-medium flex-shrink-0 hover:text-brand-800">
                          quitárselo
                        </button>
                      )}
                    </span>
                    <span className="font-mono text-gray-600 flex-shrink-0">{fmtMoney(x.valor)}</span>
                  </label>
                )
              })}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div ref={seccionRef} className="bg-white rounded-lg border border-gray-200 shadow-sm p-5 space-y-4 scroll-mt-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-semibold text-gray-800">Contratistas y cobertura del alcance</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Cada actividad del alcance pertenece a UNA asignación — lo sin asignar se ve, con su valor.
          </p>
        </div>
        {(puedeGestionar || puedeAprobar) && (
          <button onClick={abrirAsignar}
            className="text-xs px-3 py-1.5 rounded-lg font-medium border border-brand-300 text-brand-700 hover:bg-brand-50 flex-shrink-0">
            {puedeGestionar ? '＋ Asignar contratista' : '＋ Registro histórico'}
          </button>
        )}
      </div>

      {/* Condición 1: si el resumen del padre miente, SE VE */}
      {desinc.length > 0 && (
        <div className="rounded-lg bg-red-50 border border-red-300 px-3 py-2.5 text-sm text-red-800">
          <p className="font-semibold">⚠ El resumen del proyecto no coincide con sus asignaciones:</p>
          <ul className="list-disc ml-5 text-xs mt-1">{desinc.map((d, i) => <li key={i}>{d}</li>)}</ul>
          {puedeGestionar && (
            <button onClick={repararResumen} disabled={aplicando}
              className="mt-2 text-xs px-3 py-1.5 rounded-lg border border-red-300 text-red-700 hover:bg-red-100 font-medium disabled:opacity-50">
              Recalcular resumen desde las asignaciones
            </button>
          )}
        </div>
      )}

      {!cargado ? (
        <p className="text-sm text-gray-400 text-center py-3">Cargando…</p>
      ) : asigs.length === 0 ? (
        <p className="text-sm text-gray-400 text-center py-3">Sin contratistas asignados aún.</p>
      ) : (
        <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
          {asigs.map(a => {
            const margen = margenImplicitoDe(a, proyecto.snapshot)
            const revisar = requiereRevisionCobertura(a, proyecto.snapshot)
            const dir = tipoDe(a) === 'administracion_directa'
            return (
              <div key={a.id} className={`px-3 py-3 space-y-1.5 ${resaltarSenales && a.alcance_desactualizado ? 'ring-2 ring-amber-400 rounded-lg bg-amber-50/40' : ''}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-gray-800">{a.contratista_nombre}</span>
                  <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${ESTADO_ASIG_COLOR[a.estado]}`}>
                    {dir && a.estado === 'liquidada' ? 'Cerrada (adm. directa)' : ESTADO_ASIG_LABEL[a.estado]}
                  </span>
                  {dir && (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-brand-50 text-brand-700 border border-brand-200"
                      title="Administración directa: ejecución con personal propio — SIN ciclo de pago (ni aprobación de giro, ni anticipo, ni liquidación conciliada). La identidad la lleva el contratista real y su habilitación aplica igual.">
                      🏗 Administración directa
                    </span>
                  )}
                  {/* A.3 (28-oct) — el gate POR CONTRATISTA se DICE, no se
                      infiere: tres rótulos para tres hechos distintos. Solo
                      desde el tramo de proyección; los roles sin lectura de
                      la proyección no ven chips (carga best-effort). */}
                  {gatesContratista && idxRiel(proyecto.estado) >= idxRiel('enviado_a_facturacion') && (
                    dir ? (
                      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-gray-600"
                        title="Administración directa: no sale dinero a terceros — cierra por gestores sin gate (decisión 04-sep, ratificada 26-oct)">
                        gate SST: no aplica
                      </span>
                    ) : gatesContratista[a.contratista_id] ? (
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        gatesContratista[a.contratista_id].sst_gate?.estado === 'al_dia' ? 'bg-emerald-50 text-emerald-700'
                          : gatesContratista[a.contratista_id].sst_gate?.estado === 'con_novedad' ? 'bg-red-50 text-red-700'
                          : 'bg-amber-50 text-amber-800'}`}
                        title={`Gate SST del contratista en este proyecto (lo marca SST en su cola)${gatesContratista[a.contratista_id].sst_gate?.observacion ? ` — ${gatesContratista[a.contratista_id].sst_gate!.observacion}` : ''}`}>
                        gate SST: {gatesContratista[a.contratista_id].sst_gate?.estado === 'al_dia' ? '✔ al día'
                          : gatesContratista[a.contratista_id].sst_gate?.estado === 'con_novedad' ? '⚠ con novedad' : 'pendiente'}
                      </span>
                    ) : (
                      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800"
                        title="Aún no existe proyección de verificación para este contratista — la ausencia DENIEGA el pago (jamás se lee como aval)">
                        gate SST: pendiente de proyección
                      </span>
                    )
                  )}
                  {a.legacy && (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-gray-500"
                      title={`Asignación migrada del modelo anterior — su margen está calculado ${ETIQUETA_BASE_MARGEN[baseMargenDe(a)]}`}>
                      migrada
                    </span>
                  )}
                  {a.registro_historico && (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800 border border-amber-300"
                      title={`Registrada RETROACTIVAMENTE — pagada por fuera del panel, no siguió el flujo definir → aprobar → girar → liquidar. Motivo: ${a.registro_historico.motivo}`}>
                      registro histórico
                    </span>
                  )}
                  {/* Condición: el badge DICE POR QUÉ — el número que lo disparó */}
                  {revisar && margen != null && (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800"
                      title={`El costo pactado con este contratista deja un margen implícito del ${fmtNum(margen)}% sobre el CD de las actividades que tiene atribuidas (umbral: ${UMBRAL_MARGEN_IMPLICITO_REVISAR_PCT}%). Revisa sus actividades asignadas con ✂ — no se excluye del indicador hasta que un humano decida.`}>
                      ⚠ Revisar cobertura — margen implícito {fmtNum(margen)}%: probablemente no cubre todo el alcance asignado
                    </span>
                  )}
                  {a.alcance_desactualizado && (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800"
                      title={`El alcance cambió (${a.alcance_desactualizado.version === 0 ? 'ajuste manual de actividades' : `versión v${a.alcance_desactualizado.version}`}) — revisar la preliquidación`}>
                      ⚠ Preliquidación pendiente de revisar
                    </span>
                  )}
                  {/* 08-nov: la explicación VISIBLE de por qué la cobertura se
                      ve incompleta — átomos de una versión anterior (caso
                      PRY-2026-058: asignado contra la v1 de 1 ítem global). */}
                  {(() => {
                    const h = atomosHuerfanosDe(a, proyecto.snapshot)
                    return h.length > 0 && (
                      <span className="inline-flex px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-semibold"
                        title="Entró un cambio de alcance y estas actividades ya no existen en el vigente — abre «Ajustar actividades asignadas»: se listan aparte y aplicar las suelta">
                        ⚠ {h.length} actividad(es) de una versión anterior del alcance
                      </span>
                    )
                  })()}
                </div>
                {/* Bloque átomo-ítem: rollup por grupo — "entero o partido"
                    de un golpe (adenda): "Ensayos · completo" vs "· 4 de 6" */}
                <p className="text-xs text-gray-500">
                  {/* Cada grupo con tooltip de SUS actividades (código — nombre):
                      saber de qué se trata sin abrir la cotización (30-oct). */}
                  {(() => {
                    const efectivos = new Set(atomosEfectivosDe(a, proyecto.snapshot))
                    return resumenAtomosPorGrupo(a, proyecto.snapshot).map((g, i) => (
                      <span key={g.grupo}
                        title={universo.unidades.filter(x => x.grupo === g.grupo && efectivos.has(x.clave))
                          .map(x => x.titulo ?? x.etiqueta).join('\n')}>
                        {i > 0 && '  ·  '}
                        {g.grupo}{g.completo ? (g.total > 1 ? ' · completo' : '') : ` · ${g.tomados} de ${g.total}`}
                      </span>
                    ))
                  })()}{' · '}
                  <span className="font-mono">CD {fmtMoney(ventaAtomosDe(a))}</span>
                </p>
                {a.preliquidacion && dir && (
                  <p className="text-xs text-gray-500">
                    Costo propio estimado <span className="font-mono font-semibold">{fmtMoney(a.preliquidacion.valor_contratista)}</span>
                    {a.dias_equipo !== undefined && <> · {fmtNum(a.dias_equipo)} días del equipo (referencia)</>}
                  </p>
                )}
                {a.cierre_directa && (
                  <p className="text-xs text-gray-600 bg-gray-50 rounded px-2 py-1.5">
                    Cerrada: estimado <span className="font-mono">{fmtMoney(a.preliquidacion?.valor_contratista ?? 0)}</span>
                    {' → '}real <span className="font-mono font-semibold">{fmtMoney(a.cierre_directa.costo_real)}</span>
                    {a.cierre_directa.dias_reales !== undefined && <> · {fmtNum(a.cierre_directa.dias_reales)} días reales</>}
                    {a.cierre_directa.nota && <> · {a.cierre_directa.nota}</>}
                  </p>
                )}
                {a.preliquidacion && !dir && (
                  <p className="text-xs text-gray-500">
                    Contratista <span className="font-mono font-semibold">{fmtMoney(a.preliquidacion.valor_contratista)}</span>
                    {a.preliquidacion.modalidad_factura && a.preliquidacion.modalidad_factura !== 'sin_iva' && (
                      <> antes de IVA · factura {MODALIDAD_FACTURA_CORTA[a.preliquidacion.modalidad_factura]}, total con IVA <span className="font-mono">{fmtMoneyO(totalConIvaDe(a.preliquidacion))}</span></>
                    )}
                    {' · '}{MODALIDAD_CONTRATISTA_LABEL[a.modalidad]}
                    {hayAnticipoGirado(a.preliquidacion) && (
                      girosVivosDe(a.preliquidacion).length === 1
                        ? <> · anticipo girado <span className="font-mono">{fmtMoney(anticipoTotalDe(a.preliquidacion))}</span></>
                        : <> · <span title={girosDe(a.preliquidacion).map((g, i) =>
                              `giro ${i + 1}: ${fmtMoney(g.valor)}${g.anulado ? ' (ANULADO)' : ''}${g.motivo ? ` — ${g.motivo}` : ''}`).join(' · ')}>
                            Σ anticipos girados <span className="font-mono font-semibold">{fmtMoney(anticipoTotalDe(a.preliquidacion))}</span>
                            {' '}({girosVivosDe(a.preliquidacion).length} giros)
                          </span></>
                    )}
                    {anticipoTotalDe(a.preliquidacion) > acordadoDe(a.preliquidacion) && (
                      <span className="text-amber-700" title="La suma girada supera el valor acordado total — registrado con las dos cifras a la vista; se reconcilia en la liquidación">
                        {' '}· ⚠ girado sobre el acordado
                      </span>
                    )}
                    {!a.liquidacion && totalComprasReembolsos(a.compras_reembolsos) > 0 && (
                      <> · reembolsos <span className="font-mono">{fmtMoney(totalComprasReembolsos(a.compras_reembolsos))}</span> ({(a.compras_reembolsos ?? []).length})</>
                    )}
                    {a.legacy && <span className="text-gray-400"> · margen {ETIQUETA_BASE_MARGEN[baseMargenDe(a)]}</span>}
                    {a.preliquidacion.salvedad && (
                      <span className="text-amber-700" title={`Aprobó un rol de respaldo, no la titular: ${a.preliquidacion.salvedad}`}>
                        {' '}· ⚠ aprobada con salvedad
                      </span>
                    )}
                    {a.preliquidacion.ajuste_pendiente_liquidacion && (
                      <span className="text-amber-700"> · ajuste pendiente de reconocer en liquidación</span>
                    )}
                  </p>
                )}
                {/* Parte D: estado de la solicitud de anticipo EN VUELO */}
                {(() => {
                  const s = solicitudesAnticipoDe(a)[solicitudAnticipoVivaDe(a)]
                  if (!s) return null
                  return s.estado === 'solicitada' ? (
                    <p className="text-xs text-brand-700">
                      ✉ Solicitud de anticipo adicional por <span className="font-mono font-semibold">{fmtMoney(s.monto_propuesto)}</span>
                      {' '}— en evaluación de Gerencia Administrativa ·{' '}
                      <a href={s.soporte_contratista_url} target="_blank" rel="noreferrer" className="underline underline-offset-2">soporte del contratista</a>
                    </p>
                  ) : (
                    <p className="text-xs text-amber-800">
                      ↩ Solicitud de anticipo DEVUELTA — {s.devolucion?.motivo ?? 'sin motivo registrado'} · corregila y reenviala
                    </p>
                  )
                })()}
                {a.cancelacion && (
                  <p className="text-xs text-rose-700">
                    Cancelada el {fFecha(a.cancelacion.fecha)} — {a.cancelacion.motivo} · incurrido {fmtMoney(a.cancelacion.incurrido.total)}
                    {a.cancelacion.incurrido.total > 0 && a.estado === 'cancelada' && ' (pendiente de liquidar)'}
                  </p>
                )}
                {a.liquidacion && (
                  <p className="text-xs text-gray-600 bg-gray-50 rounded px-2 py-1.5">
                    {a.liquidacion.liquidacion_anticipada && '⏩ ANTICIPADA · '}
                    {a.liquidacion.es_cancelacion && 'Cierre de cancelada · '}
                    Liquidada: {fmtMoney(a.liquidacion.mano_obra)} + reembolsos {fmtMoney(a.liquidacion.diferencia)}
                    {' = '}{fmtMoney(a.liquidacion.total_final)} − anticipo {fmtMoney(a.liquidacion.anticipo_girado)}
                    {a.liquidacion.retenciones.length > 0 && <> − retenciones {fmtMoney(a.liquidacion.retenciones.reduce((s, r) => s + r.valor, 0))}</>}
                    {' → '}<span className={`font-mono font-semibold ${a.liquidacion.saldo_final < 0 ? 'text-red-700' : ''}`}>SALDO {fmtMoney(a.liquidacion.saldo_final)}</span>
                    {a.liquidacion.saldo_final < 0 && ' (pagado de más — sobre-giro visible, jamás recortado)'}
                  </p>
                )}
                {/* Parte B (28-oct): el HECHO del pago del saldo — el eslabón
                    final de la cadena. Chip de estado + pagos con fechas. */}
                {a.liquidacion && !dir && a.liquidacion.saldo_final > 0 && (
                  <p className="text-xs">
                    {saldoPagadoDe(a) ? (
                      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700"
                        title={pagosSaldoDe(a).map((p, i) => `pago ${i + 1}: ${fmtMoney(p.valor)} · ${fFecha(p.fecha)}${p.anulado ? ' (ANULADO)' : ''}${p.registro_posterior ? ' · registrado después' : ''}`).join(' · ')}>
                        💵 saldo pagado ✓ ({fmtMoney(totalPagadoSaldoDe(a))})
                      </span>
                    ) : (
                      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800"
                        title="La liquidación concilió cuánto se debe; esto registra que el dinero SALIÓ — fecha, medio y comprobante">
                        💵 saldo por pagar — restante {fmtMoney(saldoRestanteDe(a))}
                        {totalPagadoSaldoDe(a) > 0 && <> (pagado {fmtMoney(totalPagadoSaldoDe(a))})</>}
                      </span>
                    )}
                    {pagosSaldoDe(a).some(p => p.registro_posterior && !p.anulado) && (
                      <span className="ml-1 inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-gray-600"
                        title="El pago ocurrió antes y el panel se enteró después — el panel refleja lo que pasó [R8]">
                        registrado después
                      </span>
                    )}
                  </p>
                )}
                {/* 17-sep (arreglo #4): el entregable de la liquidación
                    (CM-FT-LQ-26) por asignación — directas no lo generan */}
                {a.liquidacion && !dir && (puedeGestionar || puedeAprobar || puedeLiquidar) && (
                  <div className="pt-0.5 flex flex-wrap gap-2">
                    <button onClick={() => docLiquidacion(a)} disabled={aplicando}
                      title="El documento de liquidación que se le entrega al contratista: SU alcance + conciliación (mano de obra + reembolsos − anticipo − retenciones = saldo) — jamás venta ni utilidad"
                      className="text-[11px] px-2.5 py-1 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 font-medium disabled:opacity-50">
                      📄 Liquidación (doc del contratista)
                    </button>
                    {/* Parte B (28-oct): registrar el PAGO del saldo — mismo
                        espejo de la regla que liquidar (GA titular). */}
                    {puedeLiquidar && a.liquidacion.saldo_final > 0 && !saldoPagadoDe(a) && (
                      <button onClick={() => abrirPago(a)} disabled={aplicando}
                        title="Registra que el dinero del saldo SALIÓ — fecha real, medio y comprobante obligatorios; admite pagos parciales y registro posterior"
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-emerald-500 text-emerald-700 hover:bg-emerald-50 font-semibold disabled:opacity-50">
                        💵 Registrar pago del saldo
                      </button>
                    )}
                    {puedeLiquidar && pagosSaldoDe(a).some(p => !p.anulado) && (
                      <button onClick={() => abrirCorregirPago(a)} disabled={aplicando}
                        title="Corrige el VALOR de un pago registrado o lo anula si nunca ocurrió — con motivo y traza solo-crecer; un pago no se sobrescribe"
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-amber-400 text-amber-800 hover:bg-amber-50 font-medium disabled:opacity-50">
                        ✎ Corregir pago
                      </button>
                    )}
                  </div>
                )}
                {/* P2-4: el doc del contratista NO aplica a la administración
                    directa — no hay contraparte a quien mandarle documento */}
                {a.preliquidacion && !dir && a.estado !== 'cancelada' && (puedeGestionar || puedeAprobar) && (
                  <div className="pt-0.5">
                    <button onClick={() => docContratista(a)} disabled={aplicando}
                      title="El documento que se le manda al contratista: SU alcance con observaciones + anticipo y saldo — jamás valor de venta ni utilidad"
                      className="text-[11px] px-2.5 py-1 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 font-medium disabled:opacity-50">
                      📄 Doc del contratista
                    </button>
                  </div>
                )}
                {/* SB6 — liquidar por asignación: solo gerencia, solo con el
                    proyecto en pagado_cliente (normal) o facturado (anticipada);
                    cubre anticipo_girado y cancelada CON incurrido. */}
                {puedeLiquidar && !a.liquidacion
                  && (proyecto.estado === 'pagado_cliente' || proyecto.estado === 'facturado')
                  && (a.estado === 'anticipo_girado'
                      || (a.estado === 'cancelada' && (a.cancelacion?.incurrido.total ?? 0) > 0)) && (
                  <div className="pt-0.5">
                    <button onClick={() => abrirLiquidar(a)} disabled={aplicando}
                      className="text-[11px] px-2.5 py-1 rounded-lg border border-brand-400 text-brand-700 hover:bg-brand-50 font-semibold disabled:opacity-50">
                      {esAnticipada ? '⏩ Liquidar anticipado' : '🧮 Liquidar asignación'}
                    </button>
                  </div>
                )}
                {a.alcance_desactualizado && puedeGestionar && a.estado !== 'cancelada' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input value={senalMotivo[a.id] ?? ''} onChange={e => setSenalMotivo(s => ({ ...s, [a.id]: e.target.value }))}
                      placeholder="Motivo para confirmar sin cambios…"
                      className="flex-1 min-w-[220px] px-2.5 py-1.5 border border-amber-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-amber-300" />
                    <button onClick={() => resolverSenal(a)} disabled={aplicando || !(senalMotivo[a.id] ?? '').trim()}
                      className="text-[11px] px-2.5 py-1.5 rounded-lg border border-amber-400 text-amber-800 hover:bg-amber-100 font-medium disabled:opacity-50">
                      Confirmar sin cambios
                    </button>
                  </div>
                )}
                {a.estado !== 'liquidada' && a.estado !== 'cancelada' && (
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {/* P2-4: carril de la ADMINISTRACIÓN DIRECTA — estimar/cerrar;
                        el ciclo de pago (definir/aprobar/girar/liquidar) no existe */}
                    {puedeGestionar && dir && (a.estado === 'asignada' || a.estado === 'estimada') && (
                      <button onClick={() => abrirEstimar(a)} disabled={aplicando}
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-brand-600 text-brand-700 hover:bg-brand-50 font-semibold disabled:opacity-50">
                        {a.estado === 'asignada' ? '💰 Estimar costo del equipo' : '✎ Re-estimar (con motivo)'}
                      </button>
                    )}
                    {puedeGestionar && dir && a.estado === 'estimada' && (
                      <button onClick={() => { setCerrarCostoReal(undefined); setCerrarDiasReales(undefined); setCerrarNota(''); setCerrarDTarget(a) }} disabled={aplicando}
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-emerald-500 text-emerald-700 hover:bg-emerald-50 font-semibold disabled:opacity-50">
                        ✔ Cerrar con costo real
                      </button>
                    )}
                    {puedeGestionar && !dir && a.tipo === undefined && a.estado === 'asignada' && !a.preliquidacion && (
                      <button onClick={() => marcarDirecta(a)} disabled={aplicando}
                        title="El dato no está mal, está incompleto (caso Microlink): fija el tipo SIN cancelar — el historial se conserva. Solo sin economía cargada."
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 font-medium disabled:opacity-50">
                        🏗 Marcar como administración directa
                      </button>
                    )}
                    {/* Economía v2: baja a la asignación — no mueve el estado del proyecto */}
                    {puedeGestionar && !dir && (a.estado === 'asignada' || a.estado === 'preliquidacion_definida') && (
                      <button onClick={() => abrirDefinir(a)} disabled={aplicando}
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-brand-600 text-brand-700 hover:bg-brand-50 font-semibold disabled:opacity-50">
                        {a.estado === 'asignada' ? '💰 Definir preliquidación' : '✎ Redefinir preliquidación'}
                      </button>
                    )}
                    {puedeAprobar && a.estado === 'preliquidacion_definida' && (
                      <button onClick={() => { setSalvedad(''); setAprobarTarget(a) }} disabled={aplicando}
                        title={esRespaldo ? 'Aprobación de RESPALDO: exige salvedad (la titular es Gerencia Administrativa)' : undefined}
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-emerald-500 text-emerald-700 hover:bg-emerald-50 font-semibold disabled:opacity-50">
                        {esRespaldo ? '✓ Aprobar como respaldo' : '✓ Aprobar preliquidación'}
                      </button>
                    )}
                    {puedeAprobar && a.estado === 'preliquidacion_aprobada' && (
                      <button onClick={() => abrirGirar(a)} disabled={aplicando}
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-emerald-500 text-emerald-700 hover:bg-emerald-50 font-semibold disabled:opacity-50">
                        💸 Registrar anticipo girado
                      </button>
                    )}
                    {/* 28-sep — corrección del GIRO registrado (solo gerencia,
                        paridad "Corregir compra" C3): valor equivocado o giro
                        que nunca ocurrió (anular). */}
                    {/* Parte D (31-oct) — el giro ADICIONAL pasa a DOS pasos:
                        Proyectos SOLICITA (monto + motivo + soporte del
                        contratista) y Gerencia EVALÚA (gira con fecha real y
                        comprobante, o devuelve con motivo). El botón directo
                        de un paso salió de la UI (D.2.4). */}
                    {puedeGestionar && !dir && a.estado === 'anticipo_girado' && hayAnticipoGirado(a.preliquidacion)
                      && solicitudAnticipoVivaDe(a) < 0 && (
                      <button onClick={() => abrirSolicitar(a)} disabled={aplicando}
                        title="Pide un giro ADICIONAL de anticipo: monto propuesto, motivo de la insuficiencia y soporte del contratista — lo evalúa Gerencia Administrativa"
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-brand-600 text-brand-700 hover:bg-brand-50 font-medium disabled:opacity-50">
                        ✉ Solicitar anticipo adicional
                      </button>
                    )}
                    {puedeGestionar && !dir
                      && solicitudesAnticipoDe(a)[solicitudAnticipoVivaDe(a)]?.estado === 'devuelta' && (
                      <button onClick={() => abrirSolicitar(a)} disabled={aplicando}
                        title={`Devuelta por Gerencia: ${solicitudesAnticipoDe(a)[solicitudAnticipoVivaDe(a)]?.devolucion?.motivo ?? ''} — corrige y reenvía`}
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-amber-400 text-amber-800 hover:bg-amber-50 font-medium disabled:opacity-50">
                        ↩ Corregir y reenviar solicitud
                      </button>
                    )}
                    {puedeLiquidar
                      && solicitudesAnticipoDe(a)[solicitudAnticipoVivaDe(a)]?.estado === 'solicitada' && (
                      <button onClick={() => abrirEvaluar(a)} disabled={aplicando}
                        title="Evalúa la solicitud: gira con fecha real y comprobante de la transferencia, o devuélvela con motivo"
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-emerald-500 text-emerald-700 hover:bg-emerald-50 font-semibold disabled:opacity-50">
                        💸 Evaluar solicitud de anticipo
                      </button>
                    )}
                    {puedeAprobar && a.estado === 'anticipo_girado' && hayAnticipoGirado(a.preliquidacion) && (
                      <button onClick={() => abrirCorregirAnticipo(a)} disabled={aplicando}
                        title="Corrige el VALOR de un giro registrado o lo anula si nunca ocurrió — con motivo y traza solo-crecer"
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-amber-400 text-amber-800 hover:bg-amber-50 font-medium disabled:opacity-50">
                        ✎ Corregir anticipo
                      </button>
                    )}
                    {puedeGestionar && (a.estado === 'preliquidacion_aprobada' || a.estado === 'anticipo_girado') && (
                      <button onClick={() => abrirCorregir(a)} disabled={aplicando}
                        title={proyectoEnEjecucion
                          ? 'Proyecto en ejecución: la corrección es AJUSTE trazable (se reconoce en la liquidación)'
                          : 'Antes de ejecutar: la corrección REVIERTE la aprobación y exige re-aprobación'}
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-amber-400 text-amber-800 hover:bg-amber-50 font-medium disabled:opacity-50">
                        ✎ Corregir preliquidación
                      </button>
                    )}
                    {/* 17-sep (arreglo #2): reembolso CON DUEÑO — el botón vive
                        DENTRO de la tarjeta del contratista, sin selector */}
                    {puedeGestionar && !dir && (
                      <button onClick={() => abrirReembolso(a)} disabled={aplicando}
                        title={`Compra del contratista que NEG le reconoce — pertenece a ${a.contratista_nombre} y se paga en SU liquidación`}
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-gray-400 text-gray-700 hover:bg-gray-50 font-medium disabled:opacity-50">
                        ＋ Reembolso
                      </button>
                    )}
                    {puedeGestionar && (
                      <>
                        <button onClick={() => abrirAjustar(a)} disabled={aplicando}
                          className="text-[11px] px-2.5 py-1 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 font-medium disabled:opacity-50">
                          ✂ Ajustar actividades asignadas
                        </button>
                        <button onClick={() => { setCancelarTarget(a); setCancelarMotivo('') }} disabled={aplicando}
                          className="text-[11px] px-2.5 py-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 font-medium disabled:opacity-50">
                          Cancelar asignación
                        </button>
                      </>
                    )}
                  </div>
                )}
                {/* 19-oct: la línea de tiempo de la asignación dice QUIÉN —
                    el historial existía desde P2-2 pero era write-only
                    (nadie lo pintaba); patrón "+ Ver historial" de
                    ActividadDetalle. Autor: por_nombre → lookup uid → '—';
                    'sistema' = asignaciones sintetizadas legacy. */}
                {(a.historial ?? []).length > 0 && (
                  <div className="pt-0.5">
                    <button onClick={() => setHistAbierto(h => ({ ...h, [a.id]: !h[a.id] }))}
                      className="text-[11px] text-gray-400 hover:text-gray-600 font-medium">
                      {histAbierto[a.id] ? '− Ocultar' : '+ Ver'} historial ({(a.historial ?? []).length})
                    </button>
                    {histAbierto[a.id] && (
                      <ol className="mt-1.5 space-y-1.5 border-l-2 border-gray-100 pl-3">
                        {[...(a.historial ?? [])].reverse().map((h, i) => (
                          <li key={i} className="text-xs">
                            <p className="text-gray-700">
                              {h.de
                                ? <>{ESTADO_ASIG_LABEL[h.de]} → <span className="font-medium">{ESTADO_ASIG_LABEL[h.a]}</span></>
                                : <span className="font-medium">{ESTADO_ASIG_LABEL[h.a]}</span>}
                            </p>
                            {h.motivo && <p className="text-gray-500">{h.motivo}</p>}
                            <p className="text-[11px] text-gray-400">{fFecha(h.fecha)} · {autorDe(h, nombres)}</p>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Cobertura: lo sin asignar SE VE, con su valor (decisión 3) */}
      {cargado && alcance.length > 0 && (
        cobertura.completa ? (
          <p className="text-xs text-emerald-700 bg-emerald-50 rounded px-2.5 py-1.5">
            ✓ Cobertura completa — todas las actividades del alcance tienen contratista.
          </p>
        ) : (
          <div className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2.5">
            <p className="text-sm font-semibold text-amber-800">
              Sin asignar: {cobertura.sin_asignar.length} {universo.modo === 'item' ? 'grupo(s) con ítems libres' : 'actividad(es)'} · {fmtMoney(cobertura.valor_sin_costear)} sin costear
            </p>
            {/* Bloque átomo-ítem — el radar directo: un grupo PARTIDO canta
                sus ítems y su plata sin asignar, no "se declara cubierto" */}
            <ul className="mt-1 text-xs text-amber-800 space-y-0.5">
              {cobertura.sin_asignar.map(g => (
                <li key={g.grupo} className="flex justify-between gap-3">
                  <span>
                    {g.grupo}
                    {g.parcial && <span className="ml-1.5 font-semibold">· {g.items_sin} de {g.items_total} ítems sin asignar</span>}
                  </span>
                  <span className="font-mono">{fmtMoney(g.subtotal)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[11px] text-amber-700">
              El proyecto queda FUERA del indicador presupuestal mientras el alcance no esté costeado completo.
            </p>
          </div>
        )
      )}

      {/* ── Modal: asignar ── */}
      <Modal isOpen={formOpen} onClose={() => setFormOpen(false)} title="Asignar contratista" size="lg"
        actions={[
          { label: 'Cancelar', onClick: () => setFormOpen(false), variant: 'secondary' },
          {
            label: aplicando
              ? (esHistorica ? 'Registrando…' : 'Asignando…')
              : esHistorica
                ? `Registrar histórico (${atomosSel.size} · ${fmtMoney(valorPagado ?? 0)})`
                : `Asignar (${atomosSel.size} · ${fmtMoney(cdSeleccionado)})`,
            onClick: asignar, variant: 'primary', loading: aplicando,
            disabled: !contratistaId || atomosSel.size === 0
              || (esHistorica
                ? !(valorPagado !== undefined && valorPagado > 0) || !motivoHistorico.trim()
                : (modalidad === 'solo_mano_obra' && materiales === undefined)),
          },
        ]}>
        <div className="space-y-4">
          <label className="block text-sm">
            <span className="font-medium text-gray-700">Contratista {esHistorica ? '(todos — histórico no aplica gate)' : '(habilitados)'} <span className="text-red-500">*</span></span>
            <select value={contratistaId} onChange={e => setContratistaId(e.target.value)}
              className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-300">
              <option value="">Selecciona…</option>
              {(esHistorica ? contratistas : contratistas.filter(c => c.estado === 'activo')).map(c =>
                <option key={c.id} value={c.id}>{c.nombre}{c.estado !== 'activo' ? ' (inactivo)' : ''}</option>)}
            </select>
          </label>
          {/* P2-4 · Tipo de contratación: la directa marca la AUSENCIA del
              ciclo de pago — la identidad la lleva el contratista real (para
              personal propio, el registro de NEG) y el gate de habilitación
              aplica igual. */}
          {puedeGestionar && !esHistorica && (
            <div className="flex flex-wrap gap-2 text-sm">
              {([
                ['contratista', 'Contratista (ciclo de pago completo)'],
                ['directa', '🏗 Administración directa (personal propio — sin ciclo de pago)'],
              ] as const).map(([k, label]) => (
                <label key={k} className={`px-3 py-1.5 rounded-lg border cursor-pointer ${(k === 'directa') === esDirectaNueva ? 'border-brand-600 bg-brand-50 text-brand-800 font-medium' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`}>
                  <input type="radio" name="tipo-asig" className="sr-only" checked={(k === 'directa') === esDirectaNueva}
                    onChange={() => {
                      const directa = k === 'directa'
                      setEsDirectaNueva(directa)
                      if (directa && !contratistaId) {
                        const neg = contratistas.find(c => c.id === 'contratista_neg_001')
                          ?? contratistas.find(c => /NEG\s+INGENIER/i.test(c.nombre))
                        if (neg) setContratistaId(neg.id)
                      }
                    }} />
                  {label}
                </label>
              ))}
            </div>
          )}
          {esDirectaNueva && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
              ⚠ <strong>Administración directa = ejecutar con personal propio de NEG</strong>: no habrá
              contratista a pagar — ni preliquidación, ni anticipo, ni liquidación conciliada — y la marca
              <strong> no se deshace</strong>: si fue un error, la asignación se cancela con motivo y se crea
              de nuevo. El costo del equipo propio se ESTIMA después desde la tarjeta y se cierra con el
              costo real; el material entra por órdenes de compra y compras menores, como siempre.
            </p>
          )}
          {/* Registro histórico: DECLARACIÓN DE GERENCIA (condición 03-sep) —
              el toggle solo existe para el perfil que aprueba preliquidaciones;
              la regla lo exige también del lado del servidor (gestor → 403). */}
          {puedeAprobar && (
            <label className={`flex items-start gap-2 text-sm p-2.5 rounded-lg border border-amber-200 bg-amber-50/60 ${puedeGestionar ? 'cursor-pointer' : ''}`}>
              <input type="checkbox" checked={esHistorica} disabled={!puedeGestionar}
                onChange={e => setEsHistorica(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-300 disabled:opacity-60" />
              <span>
                <span className="font-medium text-amber-900">Registro histórico (retroactivo)</span>
                <span className="block text-xs text-amber-800 mt-0.5">
                  Para contratistas a los que YA se les pagó por fuera del panel. Se registra con el
                  valor pagado y un motivo — el costo entra al indicador y al presupuesto, pero queda
                  marcado explícitamente: NO pasa por definir → aprobar → girar anticipo → liquidar.
                  Afirmar el pago es una declaración de gerencia (los gestores no pueden — regla dura).
                  Un registro histórico honesto vale más que un flujo simulado.
                </span>
              </span>
            </label>
          )}
          {esHistorica && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Valor realmente pagado <span className="text-red-500">*</span></span>
                <InputExpresion valor={valorPagado} onValor={setValorPagado} enPesos
                  className="mt-1 w-full px-3 py-2 border border-amber-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-amber-300" />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Motivo del registro retroactivo <span className="text-red-500">*</span></span>
                <input value={motivoHistorico} onChange={e => setMotivoHistorico(e.target.value)}
                  placeholder="Por qué el pago ocurrió por fuera del panel…"
                  className="mt-1 w-full px-3 py-2 border border-amber-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-300" />
              </label>
            </div>
          )}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-1.5">
              Actividades que ejecuta <span className="text-red-500">*</span>
              <span className="ml-2 text-xs font-normal text-gray-400">CD seleccionado: <span className="font-mono">{fmtMoney(cdSeleccionado)}</span></span>
            </p>
            {selectorAtomos(atomosSel, setAtomosSel)}
          </div>
          <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${esDirectaNueva ? 'hidden' : ''}`}>
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Modalidad</span>
              <select value={modalidad} onChange={e => setModalidad(e.target.value as ModalidadContratista)}
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-300">
                {MODALIDADES_CONTRATISTA.map(m => <option key={m} value={m}>{MODALIDAD_CONTRATISTA_LABEL[m]}</option>)}
              </select>
            </label>
            {modalidad === 'solo_mano_obra' && (
              <label className="block text-sm">
                <span className="font-medium text-gray-700">
                  Presupuesto materiales NEG {esHistorica
                    ? <span className="text-gray-400 font-normal">(opcional — si no se conoce, queda $0)</span>
                    : <span className="text-red-500">*</span>}
                </span>
                <InputExpresion valor={materiales} onValor={setMateriales} enPesos
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
              </label>
            )}
          </div>
          <label className="block text-sm">
            <span className="font-medium text-gray-700">Nota de criterio (opcional)</span>
            <input value={nota} onChange={e => setNota(e.target.value)}
              placeholder="Por qué este contratista…"
              className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
          </label>
        </div>
      </Modal>

      {/* ── Modal: cancelar ── */}
      <Modal isOpen={cancelarTarget !== null} onClose={() => setCancelarTarget(null)}
        title={`Cancelar asignación — ${cancelarTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => setCancelarTarget(null), variant: 'secondary' },
          { label: aplicando ? 'Cancelando…' : 'Cancelar asignación', onClick: cancelar, variant: 'danger', loading: aplicando, disabled: !cancelarMotivo.trim() },
        ]}>
        <div className="space-y-3">
          {cancelarTarget && (() => {
            const anticipo = anticipoTotalDe(cancelarTarget.preliquidacion)
            const reemb = (cancelarTarget.compras_reembolsos ?? []).reduce((s, c) => s + (c.valor || 0), 0)
            const total = anticipo + reemb
            return (
              <p className="text-sm text-gray-600">
                Sus actividades quedan LIBRES (vuelven a "sin asignar").{' '}
                {total > 0
                  ? <>Ya hay plata afuera — anticipo {fmtMoney(anticipo)} + reembolsos {fmtMoney(reemb)} = <strong>{fmtMoney(total)}</strong>: la asignación quedará <strong>pendiente de liquidar lo incurrido</strong>.</>
                  : 'Sin plata afuera: la cancelación es terminal.'}
              </p>
            )
          })()}
          <textarea value={cancelarMotivo} onChange={e => setCancelarMotivo(e.target.value)} rows={3} autoFocus
            placeholder="Motivo de la cancelación (obligatorio)…"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
        </div>
      </Modal>

      {/* ── Modal: ajustar átomos (29-sep: partir un grupo vivo + revisar
          el valor EN EL MISMO ACTO — caso Triara) ── */}
      <Modal isOpen={ajustarTarget !== null} onClose={() => { setAjustarTarget(null); setItemResaltado(null) }}
        title={`Ajustar actividades asignadas — ${ajustarTarget?.contratista_nombre ?? ''}`} size="lg"
        actions={[
          { label: 'Volver', onClick: () => { setAjustarTarget(null); setItemResaltado(null) }, variant: 'secondary' },
          {
            label: aplicando ? 'Aplicando…' : 'Aplicar ajuste', onClick: ajustar, variant: 'primary',
            loading: aplicando,
            disabled: ajustarSel.size === 0 || !ajustarMotivo.trim()
              || (!!ajustarTarget?.preliquidacion && !(ajustarValor != null && ajustarValor > 0)),
          },
        ]}>
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Qué ejecuta REALMENTE este contratista. Los ítems que sueltes quedan
            <b> libres al instante</b> para asignarlos a otro contratista.
            {itemResaltado && <> El ítem <b>resaltado en ámbar</b> es el que venías a quitarle — desmárcalo y aplica.</>}
          </p>
          {/* 08-nov (caso PRY-2026-058): huérfanos de versiones anteriores —
              APARTE, con nombre si se sabe, y aplicar los suelta (el mismo
              trato que los ítems fuera de alcance en el corte de obra). */}
          {ajustarHuerfanos.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-1">
              <p className="font-semibold">
                ⚠ {ajustarHuerfanos.length} actividad(es) de esta asignación ya no está(n) en el alcance vigente
              </p>
              <ul className="list-disc ml-4 space-y-0.5">
                {ajustarHuerfanos.map(clave => (
                  <li key={clave}>{huerfanoEtiquetas[clave] ?? 'actividad de una versión anterior del alcance (nombre no disponible)'}</li>
                ))}
              </ul>
              <p>
                Entró un cambio de alcance (hoy rige la {proyecto.cotizacion_version != null ? `v${proyecto.cotizacion_version}` : 'versión vigente'}) y
                estas actividades salieron. No se pueden conservar ni re-asignar: <b>al aplicar el ajuste se sueltan</b>,
                con constancia en el historial. Marca abajo lo que este contratista ejecuta del alcance NUEVO.
              </p>
            </div>
          )}
          {ajustarTarget && selectorAtomos(ajustarSel, setAjustarSel, ajustarTarget.id)}
          {ajustarTarget?.preliquidacion && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-2">
              <p className="text-xs text-amber-800">
                <b>El valor acordado se revisa en este mismo acto.</b> No se recalcula solo —
                el precio con el contratista es negociado, no proporcional al alcance. Confirma el
                vigente o teclea el nuevo; queda trazado en el historial.
              </p>
              <div className="flex items-center gap-3 flex-wrap text-sm">
                <span className="text-gray-600">
                  Anterior: <b className="font-mono">{fmtMoney(ajustarTarget.preliquidacion.valor_contratista)}</b>
                  {' '}· CD del alcance nuevo: <b className="font-mono">{fmtMoney(universo.unidades.filter(x => ajustarSel.has(x.clave)).reduce((s, x) => s + x.valor, 0))}</b>
                </span>
                <label className="flex items-center gap-2">
                  <span className="text-xs font-medium text-gray-700">Valor acordado <span className="text-red-500">*</span></span>
                  {ajustarTarget.preliquidacion.modalidad_factura && ajustarTarget.preliquidacion.modalidad_factura !== 'sin_iva' ? (
                    <input disabled value={fmtMoney(ajustarTarget.preliquidacion.valor_contratista)}
                      className="w-36 px-2 py-1.5 border border-gray-200 bg-gray-50 rounded-lg text-sm font-mono text-right text-gray-500" />
                  ) : (
                    <InputExpresion valor={ajustarValor} onValor={setAjustarValor} enPesos
                      className="w-36 px-2 py-1.5 border border-gray-300 rounded-lg text-sm font-mono text-right focus:outline-none focus:ring-2 focus:ring-brand-300" />
                  )}
                </label>
              </div>
              {ajustarTarget.preliquidacion.modalidad_factura && ajustarTarget.preliquidacion.modalidad_factura !== 'sin_iva' && (
                <p className="text-xs text-gray-500">
                  La preliquidación tiene desglose de factura ({MODALIDAD_FACTURA_CORTA[ajustarTarget.preliquidacion.modalidad_factura]}):
                  aquí el valor solo se confirma igual. Para cambiarlo usa «Corregir preliquidación», que recalcula el desglose.
                </p>
              )}
              {/* Margen en vivo también AQUÍ (30-oct): el ajuste es donde cambia
                  la VENTA — antes se confirmaba el valor sin ver contra qué. */}
              {ajustarValor != null && ajustarValor > 0 && (() => {
                const materiales = ajustarTarget.modalidad === 'solo_mano_obra' ? (ajustarTarget.valor_materiales ?? 0) : 0
                return (
                  <PanelMargenVivo
                    venta={universo.unidades.filter(x => ajustarSel.has(x.clave)).reduce((s, x) => s + x.valor, 0)}
                    costo={ajustarValor + materiales}
                    anterior={{
                      venta: ventaAtomosDe(ajustarTarget),
                      costo: ajustarTarget.preliquidacion!.valor_contratista + materiales,
                    }} />
                )
              })()}
              {ajustarTarget.preliquidacion.aprobada_por && (
                <p className="text-[11px] text-amber-700">
                  {proyectoEnEjecucion
                    ? 'Proyecto en ejecución: la aprobación se conserva y el cambio queda como AJUSTE pendiente de reconocer en la liquidación.'
                    : 'La preliquidación está APROBADA: el ajuste revierte la aprobación y Gerencia debe re-aprobar.'}
                </p>
              )}
              {/* Guarda 29-sep: sobre-giro dicho EN EL MOMENTO, no descubierto
                  en la liquidación tres meses después. Advierte, no bloquea. */}
              {anticipoTotalDe(ajustarTarget.preliquidacion) > 0
                && ajustarValor != null && ajustarValor < anticipoTotalDe(ajustarTarget.preliquidacion) && (
                <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1.5">
                  ⚠ El valor confirmado ({fmtMoney(ajustarValor)}) queda POR DEBAJO de lo ya
                  girado ({fmtMoney(anticipoTotalDe(ajustarTarget.preliquidacion))} — Σ de giros vivos): el giro pasa a ser un
                  SOBREPAGO de {fmtMoney(anticipoTotalDe(ajustarTarget.preliquidacion) - ajustarValor)} a
                  recuperar del contratista. Se puede aplicar igual — quedará en el historial y se
                  reconcilia en la liquidación.
                </p>
              )}
            </div>
          )}
          <input value={ajustarMotivo} onChange={e => setAjustarMotivo(e.target.value)}
            placeholder="Motivo del ajuste (obligatorio)…"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
        </div>
      </Modal>

      {/* ── Modal: definir preliquidación (gestores) ── */}
      <Modal isOpen={definirTarget !== null} onClose={() => setDefinirTarget(null)}
        title={`Definir preliquidación — ${definirTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => setDefinirTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Guardando…' : 'Definir preliquidación', onClick: definir, variant: 'primary',
            loading: aplicando, disabled: !definirFactura,
          },
        ]}>
        <div className="space-y-3">
          {definirTarget && (
            <p className="text-sm text-gray-600">
              CD de sus actividades: <span className="font-mono font-semibold">{fmtMoney(ventaAtomosDe(definirTarget))}</span>
              {' '}· {MODALIDAD_CONTRATISTA_LABEL[definirTarget.modalidad]}
              {definirTarget.modalidad === 'solo_mano_obra' && <> · materiales NEG {fmtMoney(definirTarget.valor_materiales ?? 0)}</>}
              . La aprueba Gerencia Administrativa (segregación de funciones).
            </p>
          )}
          {/* 02-dic: desglose de factura (modalidad obligatoria sin default).
              En sin_iva la palanca margen ↔ valor de la Parte E es el campo
              del valor único; en IVA/AIU el margen queda en solo lectura. */}
          {definirTarget && (
            <EditorDesgloseFactura nombre="definir-modalidad-factura"
              contratistaDocumento={definirTarget.contratista_documento}
              modalidad={definirModalidad} onModalidad={setDefinirModalidad}
              componentes={definirComps} onComponentes={setDefinirComps}
              anticipoPct={definirPct ?? 50}
              campoSinIva={
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-sm">
                    <span className="font-medium text-gray-700">Valor del contratista (sin IVA) <span className="text-red-500">*</span></span>
                    <InputExpresion valor={definirValor} onValor={setDefinirValor} enPesos
                      className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
                  </label>
                  {(() => {
                    const venta = ventaAtomosDe(definirTarget)
                    const materiales = materialesDe(definirTarget)
                    // D2 (caso 058): con venta irresoluble la palanca NO escribe
                    // nada — se desactiva y dice por qué. Derivar sobre base vacía
                    // entrega un cero con cara de respuesta.
                    if (!(venta > 0)) return (
                      <label className="block text-sm">
                        <span className="font-medium text-gray-400">Margen %</span>
                        <input disabled value="—"
                          className="mt-1 w-full px-3 py-2 border border-gray-200 bg-gray-50 rounded-lg text-sm text-right font-mono text-gray-400" />
                        <span className="mt-1 block text-[11px] text-amber-700">
                          No se puede derivar por % — la venta de las actividades asignadas no se pudo resolver ($0). El valor en pesos sí se puede teclear.
                        </span>
                      </label>
                    )
                    const m = margenEnVivoDe(venta, (definirValor ?? 0) + materiales).margen_pct
                    return (
                      <label className="block text-sm">
                        <span className="font-medium text-gray-700">Margen % <span className="text-gray-400 font-normal">(deriva el valor)</span></span>
                        <InputExpresion valor={definirValor !== undefined && m != null ? Math.round(m * 100) / 100 : undefined}
                          onValor={v => { if (v !== undefined) setDefinirValor(Math.max(0, Math.round(contratistaDesdeMargen(venta, v)) - materiales)) }}
                          className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
                      </label>
                    )
                  })()}
                </div>
              } />
          )}
          <label className="block text-sm max-w-[12rem]">
            <span className="font-medium text-gray-700">Anticipo % <span className="text-gray-400 font-normal">(sobre el total con IVA)</span></span>
            <InputExpresion valor={definirPct} onValor={setDefinirPct}
              className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
          </label>
          {definirTarget && (
            <PanelMargenVivo venta={ventaAtomosDe(definirTarget)}
              costo={(definirBase ?? 0) + materialesDe(definirTarget)} />
          )}
        </div>
      </Modal>

      {/* ── Modal: aprobar preliquidación (gerencia titular / respaldo con salvedad) ── */}
      <Modal isOpen={aprobarTarget !== null} onClose={() => { setAprobarTarget(null); setSalvedad('') }}
        title={`Aprobar preliquidación — ${aprobarTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => { setAprobarTarget(null); setSalvedad('') }, variant: 'secondary' },
          {
            label: aplicando ? 'Aprobando…' : esRespaldo ? 'Aprobar con salvedad' : 'Aprobar',
            onClick: aprobar, variant: 'primary', loading: aplicando,
            disabled: esRespaldo && !salvedad.trim(),
          },
        ]}>
        <div className="space-y-3">
          {aprobarTarget?.preliquidacion && (
            <p className="text-sm text-gray-600">
              {aprobarTarget.contratista_nombre} · <span className="font-mono font-semibold">{fmtMoney(aprobarTarget.preliquidacion.valor_contratista)}</span> antes de IVA
              {' '}· factura {MODALIDAD_FACTURA_CORTA[facturaDe(aprobarTarget.preliquidacion).modalidad]}, total con IVA <span className="font-mono">{fmtMoneyO(totalConIvaDe(aprobarTarget.preliquidacion))}</span>
              {' '}· anticipo {aprobarTarget.preliquidacion.anticipo_pct}% ({fmtMoneyO(anticipoValorDe(aprobarTarget.preliquidacion))})
              {' '}· {aprobarTarget.atomos.length} actividad(es).
            </p>
          )}
          {esRespaldo && (
            <div>
              <p className="text-xs text-amber-800 bg-amber-50 rounded px-2.5 py-1.5 mb-2">
                Aprobación de RESPALDO — la titular es Gerencia Administrativa. Justifica por qué apruebas tú.
              </p>
              <textarea value={salvedad} onChange={e => setSalvedad(e.target.value)} rows={2} autoFocus
                placeholder="Salvedad (obligatoria)…"
                className="w-full px-3 py-2 border border-amber-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-300" />
            </div>
          )}
        </div>
      </Modal>

      {/* ── Modal: registrar anticipo girado (gerencia) ── */}
      {/* ── 28-sep: corregir/anular el anticipo registrado ── */}
      <Modal isOpen={corrAnticipoTarget !== null} onClose={() => setCorrAnticipoTarget(null)}
        title={`Corregir anticipo — ${corrAnticipoTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => setCorrAnticipoTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Guardando…' : corrAnticipoAnular ? 'Anular el giro' : 'Guardar corrección',
            onClick: guardarCorreccionAnticipo, variant: 'primary', loading: aplicando,
            disabled: !corrAnticipoMotivo.trim()
              || corrAnticipoIndice == null
              || (!corrAnticipoAnular && !(corrAnticipoValor != null && corrAnticipoValor > 0
                  && corrAnticipoValor !== girosDe(corrAnticipoTarget?.preliquidacion)[corrAnticipoIndice]?.valor)),
          },
        ]}>
        {corrAnticipoTarget && (
          <div className="space-y-3">
            {girosVivosDe(corrAnticipoTarget.preliquidacion).length > 1 ? (
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Giro a corregir <span className="text-red-500">*</span></span>
                <select value={corrAnticipoIndice ?? ''} onChange={e => {
                    const i = e.target.value === '' ? undefined : Number(e.target.value)
                    setCorrAnticipoIndice(i)
                    setCorrAnticipoValor(i != null ? girosDe(corrAnticipoTarget.preliquidacion)[i]?.valor : undefined)
                  }}
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300">
                  <option value="">— elige el giro —</option>
                  {girosDe(corrAnticipoTarget.preliquidacion).map((g, i) => g.anulado ? null : (
                    <option key={i} value={i}>
                      Giro {i + 1} · {fmtMoney(g.valor)} · {fFecha(g.fecha)}{g.motivo ? ` · ${g.motivo.slice(0, 40)}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="text-sm text-gray-600">
                Registrado: <b className="font-mono">{fmtMoney(corrAnticipoIndice != null ? (girosDe(corrAnticipoTarget.preliquidacion)[corrAnticipoIndice]?.valor ?? 0) : 0)}</b>
                {' '}el {fFecha(corrAnticipoIndice != null ? girosDe(corrAnticipoTarget.preliquidacion)[corrAnticipoIndice]?.fecha : undefined)}.
              </p>
            )}
            <p className="text-sm text-gray-600">
              La corrección deja traza <b>solo-crecer</b> en el giro (viejo → nuevo + motivo) y SALE en el
              documento del contratista; la fecha y quién lo registró se conservan.
            </p>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={corrAnticipoAnular}
                onChange={e => setCorrAnticipoAnular(e.target.checked)} className="w-4 h-4 accent-rose-600" />
              El giro <b>nunca ocurrió</b> — anularlo
              {girosVivosDe(corrAnticipoTarget.preliquidacion).length === 1
                ? <> (sin giros vivos, la asignación vuelve a «Preliquidación aprobada»)</>
                : <> (los demás giros siguen vigentes)</>}
            </label>
            {!corrAnticipoAnular && (
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Valor real girado <span className="text-red-500">*</span></span>
                <InputExpresion valor={corrAnticipoValor} onValor={setCorrAnticipoValor} enPesos
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono text-right focus:outline-none focus:ring-2 focus:ring-brand-300" />
              </label>
            )}
            {corrAnticipoAnular && proyectoEnEjecucion && girosVivosDe(corrAnticipoTarget.preliquidacion).length === 1 && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                ⚠ Este proyecto ya está en ejecución y quedará <b>sin ningún anticipo girado</b>. La
                ejecución ocurrida es un hecho — el gate de anticipo era para ENTRAR, no para quedarse —
                pero quien anula debe saberlo antes de confirmar.
              </p>
            )}
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Motivo <span className="text-red-500">*</span></span>
              <textarea value={corrAnticipoMotivo} onChange={e => setCorrAnticipoMotivo(e.target.value)} rows={2} autoFocus
                placeholder="Por qué se corrige o anula el giro registrado…"
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
          </div>
        )}
      </Modal>

      <Modal isOpen={girarTarget !== null} onClose={() => setGirarTarget(null)}
        title={`Registrar anticipo girado — ${girarTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => setGirarTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Registrando…' : 'Registrar giro', onClick: girar, variant: 'primary',
            loading: aplicando, disabled: !(girarValor !== undefined && girarValor > 0) || !girarFecha,
          },
        ]}>
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            El giro ya ocurrió por tesorería — aquí se REGISTRA (el SIGP no ejecuta dinero).
          </p>
          {/* 04-nov — la señal viaja con el objeto: tras una reversión
              re-aprobada la asignación puede volver acá CON giros vivos; este
              registro AÑADE otro giro, no reemplaza (caso 056). */}
          {girarTarget?.preliquidacion && hayAnticipoGirado(girarTarget.preliquidacion) && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
              ⚠ Σ ya girada a este contratista:{' '}
              <b className="font-mono">{fmtMoney(anticipoTotalDe(girarTarget.preliquidacion))}</b>
              {' '}({girosVivosDe(girarTarget.preliquidacion).length} giro{girosVivosDe(girarTarget.preliquidacion).length === 1 ? '' : 's'} vivo{girosVivosDe(girarTarget.preliquidacion).length === 1 ? '' : 's'}).
              Registrar aquí <strong>AÑADE otro giro</strong> — si solo venís de re-aprobar una
              corrección y el dinero ya salió una vez, no registres de nuevo.
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Valor girado <span className="text-red-500">*</span></span>
              <InputExpresion valor={girarValor} onValor={setGirarValor} enPesos
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Fecha del giro <span className="text-red-500">*</span></span>
              <input type="date" value={girarFecha} onChange={e => setGirarFecha(e.target.value)}
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
          </div>
          {/* Aviso C.4 (28-oct): giro por encima del valor acordado total — las
              dos cifras a la vista, jamás bloqueo; queda en el historial. */}
          {girarTarget?.preliquidacion && girarValor != null
            && girarValor + anticipoTotalDe(girarTarget.preliquidacion) > acordadoDe(girarTarget.preliquidacion) && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
              ⚠ El giro ({fmtMoney(girarValor)}) queda <b>por encima del valor acordado total</b>
              {' '}({fmtMoney(acordadoDe(girarTarget.preliquidacion))}). No se bloquea — puede haber
              razón — pero el historial dejará constancia de que se registró sabiéndolo.
            </p>
          )}
        </div>
      </Modal>

      {/* ── Parte D: SOLICITAR (o corregir y reenviar) anticipo adicional ── */}
      <Modal isOpen={solTarget !== null} onClose={() => setSolTarget(null)}
        title={`${solReenvio ? 'Corregir y reenviar solicitud' : 'Solicitar anticipo adicional'} — ${solTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => setSolTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Enviando…' : (solReenvio ? 'Reenviar solicitud' : 'Enviar solicitud'), onClick: solicitar, variant: 'primary',
            loading: aplicando,
            disabled: !(solMonto !== undefined && solMonto > 0) || !solMotivo.trim() || !solSoporte,
          },
        ]}>
        {solTarget && (
          <div className="space-y-3">
            {solReenvio && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                ↩ Devuelta por Gerencia: <b>{solicitudesAnticipoDe(solTarget)[solicitudAnticipoVivaDe(solTarget)]?.devolucion?.motivo ?? '—'}</b>
              </p>
            )}
            <p className="text-sm text-gray-600">
              Ya girado: <b className="font-mono">{fmtMoney(anticipoTotalDe(solTarget.preliquidacion))}</b>
              {' '}({girosVivosDe(solTarget.preliquidacion).length} giro{girosVivosDe(solTarget.preliquidacion).length === 1 ? '' : 's'})
              {' '}· valor acordado <b className="font-mono">{solTarget.preliquidacion ? fmtMoney(acordadoDe(solTarget.preliquidacion)) : '—'}</b>.
              La solicitud la evalúa Gerencia Administrativa: gira con el comprobante de la
              transferencia, o la devuelve con motivo (editable y reenviable).
            </p>
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Monto propuesto <span className="text-red-500">*</span></span>
              <InputExpresion valor={solMonto} onValor={setSolMonto} enPesos
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Motivo de la insuficiencia <span className="text-red-500">*</span></span>
              <textarea value={solMotivo} onChange={e => setSolMotivo(e.target.value)} rows={2}
                placeholder="Por qué lo ya girado no alcanza (queda en la solicitud, en el giro y en el historial)…"
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Soporte del contratista <span className="text-red-500">*</span></span>
              <input type="file" accept="application/pdf,image/*"
                onChange={e => setSolSoporte(e.target.files?.[0] ?? null)}
                className="mt-1 w-full text-sm text-gray-600 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border file:border-gray-300 file:bg-white file:text-sm" />
              <span className="text-[11px] text-gray-500">
                Prueba POR QUÉ hace falta (del contratista). Es DISTINTO del comprobante del giro,
                que lo adjunta Gerencia al girar — nunca un campo compartido.
              </span>
            </label>
          </div>
        )}
      </Modal>

      {/* ── Parte D: Gerencia EVALÚA la solicitud — gira o devuelve ── */}
      <Modal isOpen={evalTarget !== null} onClose={() => setEvalTarget(null)}
        title={`Evaluar solicitud de anticipo — ${evalTarget?.contratista_nombre ?? ''}`} size="lg"
        actions={[
          { label: 'Volver', onClick: () => setEvalTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Devolviendo…' : 'Devolver con motivo', onClick: devolverSol, variant: 'secondary',
            loading: aplicando, disabled: !devMotivo.trim(),
          },
          {
            label: aplicando ? 'Girando…' : 'Girar anticipo', onClick: girarDesdeSol, variant: 'primary',
            loading: aplicando,
            disabled: !(adicValor !== undefined && adicValor > 0) || !adicFecha || !adicSoporte,
          },
        ]}>
        {evalTarget && (() => {
          const s = solicitudesAnticipoDe(evalTarget)[solicitudAnticipoVivaDe(evalTarget)]
          if (!s) return null
          const materiales = evalTarget.modalidad === 'solo_mano_obra' ? (evalTarget.valor_materiales ?? 0) : 0
          return (
            <div className="space-y-3">
              <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm space-y-1">
                <p>
                  <b className="font-mono">{fmtMoney(s.monto_propuesto)}</b> propuestos por {s.por_nombre ?? s.solicitado_por}
                  {' '}· <a href={s.soporte_contratista_url} target="_blank" rel="noreferrer" className="text-brand-700 underline underline-offset-2">soporte del contratista</a>
                </p>
                <p className="text-gray-600">Motivo de la insuficiencia: {s.motivo}</p>
                <p className="text-gray-600">
                  Σ ya girada <b className="font-mono">{fmtMoney(anticipoTotalDe(evalTarget.preliquidacion))}</b>
                  {' '}({girosVivosDe(evalTarget.preliquidacion).length} giro{girosVivosDe(evalTarget.preliquidacion).length === 1 ? '' : 's'})
                  {' '}· valor acordado <b className="font-mono">{evalTarget.preliquidacion ? fmtMoney(acordadoDe(evalTarget.preliquidacion)) : '—'}</b>
                </p>
              </div>
              {/* El margen donde se decide (Parte E): girar más plata a un
                  contratista se evalúa viendo contra qué venta y qué margen. */}
              <PanelMargenVivo
                venta={ventaAtomosDe(evalTarget)}
                costo={(evalTarget.preliquidacion?.valor_contratista ?? 0) + materiales} />
              {adicValor != null && evalTarget.preliquidacion
                && adicValor + anticipoTotalDe(evalTarget.preliquidacion) > acordadoDe(evalTarget.preliquidacion) && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                  ⚠ Con este giro la suma ({fmtMoney(adicValor + anticipoTotalDe(evalTarget.preliquidacion))}) queda
                  {' '}<b>por encima del valor acordado total</b> ({fmtMoney(acordadoDe(evalTarget.preliquidacion))}).
                  No se bloquea — puede haber razón — pero el historial dejará constancia y la
                  diferencia se reconcilia en la liquidación.
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-sm">
                  <span className="font-medium text-gray-700">Valor a girar <span className="text-red-500">*</span></span>
                  <InputExpresion valor={adicValor} onValor={setAdicValor} enPesos
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
                  <span className="text-[11px] text-gray-500">Puede diferir del propuesto — se gira lo que giró tesorería; si difiere, queda dicho con las dos cifras.</span>
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-gray-700">Fecha REAL del giro <span className="text-red-500">*</span></span>
                  <input type="date" value={adicFecha} onChange={e => setAdicFecha(e.target.value)}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
                </label>
              </div>
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Comprobante de la transferencia <span className="text-red-500">*</span></span>
                <input type="file" accept="application/pdf,image/*"
                  onChange={e => setAdicSoporte(e.target.files?.[0] ?? null)}
                  className="mt-1 w-full text-sm text-gray-600 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border file:border-gray-300 file:bg-white file:text-sm" />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-gray-700">O devolver con motivo</span>
                <input value={devMotivo} onChange={e => setDevMotivo(e.target.value)}
                  placeholder="Motivo de la devolución (vuelve al solicitante, editable y reenviable)…"
                  className="mt-1 w-full px-3 py-2 border border-amber-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-300" />
              </label>
            </div>
          )
        })()}
      </Modal>

      {/* ── Parte B (28-oct): registrar el PAGO del saldo ── */}
      <Modal isOpen={pagoTarget !== null} onClose={() => setPagoTarget(null)}
        title={`Pago del saldo — ${pagoTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => setPagoTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Registrando…' : 'Registrar pago', onClick: registrarPago, variant: 'primary',
            loading: aplicando,
            disabled: !(pagoValor !== undefined && pagoValor > 0) || !pagoFecha || !pagoSoporte,
          },
        ]}>
        {pagoTarget && (
          <div className="space-y-3">
            <p className="text-sm text-gray-600">
              Saldo de la liquidación: <b className="font-mono">{fmtMoney(pagoTarget.liquidacion?.saldo_final ?? 0)}</b>
              {totalPagadoSaldoDe(pagoTarget) > 0 && <> · ya pagado <b className="font-mono">{fmtMoney(totalPagadoSaldoDe(pagoTarget))}</b></>}
              {' '}· restante <b className="font-mono">{fmtMoney(saldoRestanteDe(pagoTarget))}</b>.
              El pago ya ocurrió por tesorería — aquí se REGISTRA el hecho con su fecha real
              (si fue antes y el panel se entera hoy, queda como «registrado después» — lo que no
              puede es faltar).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Valor <span className="text-red-500">*</span></span>
                <InputExpresion valor={pagoValor} onValor={setPagoValor} enPesos
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Fecha REAL del pago <span className="text-red-500">*</span></span>
                <input type="date" value={pagoFecha} max={diaBogota(Date.now())}
                  onChange={e => setPagoFecha(e.target.value)}
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Medio <span className="text-red-500">*</span></span>
                <select value={pagoMedio} onChange={e => setPagoMedio(e.target.value as MedioPagoSaldo)}
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300">
                  <option value="transferencia">Transferencia</option>
                  <option value="consignacion">Consignación</option>
                  <option value="cheque">Cheque</option>
                  <option value="otro">Otro</option>
                </select>
              </label>
            </div>
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Comprobante del pago <span className="text-red-500">*</span></span>
              <input type="file" accept="application/pdf,image/*"
                onChange={e => setPagoSoporte(e.target.files?.[0] ?? null)}
                className="mt-1 w-full text-sm text-gray-600 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border file:border-gray-300 file:bg-white file:text-sm" />
            </label>
            {pagoValor != null && pagoTarget.liquidacion
              && pagoValor !== Math.round(saldoRestanteDe(pagoTarget)) && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                ⚠ El valor difiere del restante ({fmtMoney(saldoRestanteDe(pagoTarget))}) — un pago
                parcial es válido; si lo pagado supera el saldo, queda visible y se reconcilia.
              </p>
            )}
            {pagoFecha && pagoFecha < new Date().toISOString().slice(0, 10) && (
              <p className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded px-2 py-1.5">
                Registro POSTERIOR: la fecha real es anterior a hoy — quedará marcado «registrado
                después» (rótulo honesto, no castigo).
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* ── Parte B: corregir/anular un pago del saldo ── */}
      <Modal isOpen={corrPagoTarget !== null} onClose={() => setCorrPagoTarget(null)}
        title={`Corregir pago del saldo — ${corrPagoTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => setCorrPagoTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Guardando…' : corrPagoAnular ? 'Anular el pago' : 'Guardar corrección',
            onClick: guardarCorreccionPago, variant: 'primary', loading: aplicando,
            disabled: !corrPagoMotivo.trim()
              || corrPagoIndice == null
              || (!corrPagoAnular && !(corrPagoValor != null && corrPagoValor > 0
                  && corrPagoValor !== pagosSaldoDe(corrPagoTarget)[corrPagoIndice]?.valor)),
          },
        ]}>
        {corrPagoTarget && (
          <div className="space-y-3">
            {pagosSaldoDe(corrPagoTarget).filter(p => !p.anulado).length > 1 ? (
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Pago a corregir <span className="text-red-500">*</span></span>
                <select value={corrPagoIndice ?? ''} onChange={e => {
                    const i = e.target.value === '' ? undefined : Number(e.target.value)
                    setCorrPagoIndice(i)
                    setCorrPagoValor(i != null ? pagosSaldoDe(corrPagoTarget)[i]?.valor : undefined)
                  }}
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300">
                  <option value="">— elige el pago —</option>
                  {pagosSaldoDe(corrPagoTarget).map((p, i) => p.anulado ? null : (
                    <option key={i} value={i}>Pago {i + 1} · {fmtMoney(p.valor)} · {fFecha(p.fecha)}</option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="text-sm text-gray-600">
                Registrado: <b className="font-mono">{fmtMoney(corrPagoIndice != null ? (pagosSaldoDe(corrPagoTarget)[corrPagoIndice]?.valor ?? 0) : 0)}</b>
                {' '}el {fFecha(corrPagoIndice != null ? pagosSaldoDe(corrPagoTarget)[corrPagoIndice]?.fecha : undefined)}.
              </p>
            )}
            <p className="text-sm text-gray-600">
              Un pago registrado <b>no se sobrescribe</b>: la corrección deja traza solo-crecer y la
              anulación lo marca sin borrarlo — mismo tratamiento que los giros de anticipo.
            </p>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={corrPagoAnular}
                onChange={e => setCorrPagoAnular(e.target.checked)} className="w-4 h-4 accent-rose-600" />
              El pago <b>nunca ocurrió</b> — anularlo
            </label>
            {!corrPagoAnular && (
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Valor real pagado <span className="text-red-500">*</span></span>
                <InputExpresion valor={corrPagoValor} onValor={setCorrPagoValor} enPesos
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono text-right focus:outline-none focus:ring-2 focus:ring-brand-300" />
              </label>
            )}
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Motivo <span className="text-red-500">*</span></span>
              <textarea value={corrPagoMotivo} onChange={e => setCorrPagoMotivo(e.target.value)} rows={2} autoFocus
                placeholder="Por qué se corrige o anula el pago registrado…"
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
          </div>
        )}
      </Modal>

      {/* ── Modal: reembolso CON DUEÑO (17-sep) — titulado con el contratista:
          no hay selector de asignación; el dueño es la tarjeta que lo abrió ── */}
      <Modal isOpen={reembTarget !== null} onClose={() => setReembTarget(null)}
        title={`Reembolso para ${reembTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => setReembTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Registrando…' : `Registrar reembolso de ${reembTarget?.contratista_nombre ?? ''}`,
            onClick: agregarReembolso, variant: 'primary', loading: aplicando,
            disabled: !reembConcepto.trim() || !reembValor || reembValor <= 0,
          },
        ]}>
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Compra que hizo <strong>{reembTarget?.contratista_nombre}</strong> y NEG le reconoce —
            línea separada de su mano de obra; se paga en <strong>su</strong> liquidación
            (y entra al indicador presupuestal de inmediato).
          </p>
          {/* C.5 (28-oct): el camino del reembolso NO es un anticipo — dicho
              donde se registra, no descubierto en la liquidación. */}
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
            ⚠ <b>Un anticipo NO se registra aquí.</b> Un reembolso SUMA al costo del proyecto y al
            total a pagar de la liquidación; un anticipo registrado como reembolso se pagaría DOS
            veces e inflaría el indicador. Los giros de anticipo van en «💸 Registrar anticipo» de
            la misma tarjeta, o — si lo girado no alcanza — por «✉ Solicitar anticipo adicional»
            (lo evalúa y gira Gerencia Administrativa).
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Concepto <span className="text-red-500">*</span></span>
              <input value={reembConcepto} onChange={e => setReembConcepto(e.target.value)}
                placeholder="Ej: tornillería galvanizada para la torre"
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Valor <span className="text-red-500">*</span></span>
              <InputExpresion valor={reembValor} onValor={setReembValor} enPesos
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
          </div>
          <label className="block text-sm">
            <span className="font-medium text-gray-700">Soporte (factura/recibo, opcional)</span>
            <input type="file" accept=".pdf,image/*" onChange={e => setReembSoporte(e.target.files?.[0] ?? null)}
              className="mt-1 block text-xs text-gray-600" />
          </label>
        </div>
      </Modal>

      {/* ── Modal: corregir preliquidación (Hotfix B por asignación) ── */}
      <Modal isOpen={corregirTarget !== null} onClose={() => setCorregirTarget(null)}
        title={`Corregir preliquidación — ${corregirTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => setCorregirTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Corrigiendo…' : 'Aplicar corrección', onClick: corregir, variant: 'primary',
            loading: aplicando,
            // D3: >0 igual que definir · D4: con girado encima y cifras
            // absurdas, sin el checkbox consciente no se guarda
            disabled: !corregirFactura || !corregirMotivo.trim()
              || (corregirRequiereConfirmo && !corregirConfirmo),
          },
        ]}>
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            {proyectoEnEjecucion
              ? 'Proyecto en ejecución: la corrección es un AJUSTE trazable — conserva la aprobación (válida para el anticipo) y queda pendiente de reconocer en la liquidación.'
              : 'Antes de ejecutar: la corrección REVIERTE la aprobación (queda en el historial) y exige re-aprobación de Gerencia Administrativa.'}
            {corregirTarget?.alcance_desactualizado && ' Corregir también resuelve la señal de alcance desactualizado.'}
          </p>
          {corregirTarget && (
            <EditorDesgloseFactura nombre="corregir-modalidad-factura"
              contratistaDocumento={corregirTarget.contratista_documento}
              modalidad={corregirModalidad} onModalidad={setCorregirModalidad}
              componentes={corregirComps} onComponentes={setCorregirComps}
              anticipoPct={corregirPct ?? corregirTarget.preliquidacion?.anticipo_pct ?? 50}
              campoSinIva={
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-sm">
                    <span className="font-medium text-gray-700">Nuevo valor del contratista (sin IVA) <span className="text-red-500">*</span></span>
                    <InputExpresion valor={corregirValor} onValor={cambiarCorregirValor} enPesos
                      className="mt-1 w-full px-3 py-2 border border-amber-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-amber-300" />
                  </label>
                  {(() => {
                    const venta = ventaAtomosDe(corregirTarget)
                    const materiales = materialesDe(corregirTarget)
                    // D2 (caso 058): con venta irresoluble la palanca NO escribe
                    // nada — así se escribió el 0 del PRY-2026-058.
                    if (!(venta > 0)) return (
                      <label className="block text-sm">
                        <span className="font-medium text-gray-400">Margen %</span>
                        <input disabled value="—"
                          className="mt-1 w-full px-3 py-2 border border-gray-200 bg-gray-50 rounded-lg text-sm text-right font-mono text-gray-400" />
                        <span className="mt-1 block text-[11px] text-amber-700">
                          No se puede derivar por % — la venta de las actividades asignadas no se pudo resolver ($0). El valor en pesos sí se puede teclear.
                        </span>
                      </label>
                    )
                    const m = margenEnVivoDe(venta, (corregirValor ?? 0) + materiales).margen_pct
                    return (
                      <label className="block text-sm">
                        <span className="font-medium text-gray-700">Margen % <span className="text-gray-400 font-normal">(deriva el valor)</span></span>
                        <InputExpresion valor={corregirValor !== undefined && m != null ? Math.round(m * 100) / 100 : undefined}
                          onValor={v => { if (v !== undefined) cambiarCorregirValor(Math.max(0, Math.round(contratistaDesdeMargen(venta, v)) - materiales)) }}
                          className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
                      </label>
                    )
                  })()}
                </div>
              } />
          )}
          <label className="block text-sm max-w-[12rem]">
            <span className="font-medium text-gray-700">Anticipo % <span className="text-gray-400 font-normal">(sobre el total con IVA)</span></span>
            <InputExpresion valor={corregirPct} onValor={setCorregirPct}
              className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
          </label>
          {corregirTarget && (
            <PanelMargenVivo venta={ventaAtomosDe(corregirTarget)}
              costo={(corregirDeriv.base_antes_iva ?? 0) + materialesDe(corregirTarget)} />
          )}
          {corregirRequiereConfirmo && corregirTarget && corregirReconocido !== null && (
            <label className="flex items-start gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2 cursor-pointer">
              <input type="checkbox" checked={corregirConfirmo}
                onChange={e => setCorregirConfirmo(e.target.checked)} className="mt-0.5" />
              <span>
                Registro sabiendo que el valor queda en <b className="font-mono">{fmtMoney(corregirReconocido)}</b> con{' '}
                <b className="font-mono">{fmtMoney(corregirGirado)}</b> ya girados
                {corregirMargenNuevo?.implausible && corregirMargenNuevo.margen_pct != null && (
                  <> y margen del <b className="font-mono">{fmtNum(Math.round(corregirMargenNuevo.margen_pct * 10) / 10)} %</b> (umbral {UMBRAL_MARGEN_IMPLICITO_REVISAR_PCT} %)</>
                )}. Las cifras quedan en el historial.
              </span>
            </label>
          )}
          <input value={corregirMotivo} onChange={e => setCorregirMotivo(e.target.value)}
            placeholder="Motivo de la corrección (obligatorio)…"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-300" />
        </div>
      </Modal>

      {/* ── Modal P2-4: estimar costo del equipo propio ── */}
      <Modal isOpen={estimarTarget !== null} onClose={() => setEstimarTarget(null)}
        title={`${estimarTarget?.estado === 'estimada' ? 'Re-estimar' : 'Estimar'} costo del equipo — administración directa`}
        actions={[
          { label: 'Volver', onClick: () => setEstimarTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Guardando…' : 'Guardar estimación', onClick: estimar, variant: 'primary',
            loading: aplicando,
            disabled: !(estimarCosto !== undefined && estimarCosto > 0)
              || (estimarTarget?.estado === 'estimada' && !estimarMotivo.trim()),
          },
        ]}>
        <div className="space-y-3">
          {estimarTarget && (
            <p className="text-sm text-gray-600">
              CD de sus actividades: <span className="font-mono font-semibold">{fmtMoney(ventaAtomosDe(estimarTarget))}</span>.
              Sin aprobación de gerencia — no hay giro a terceros; el control es la señal de
              implausibilidad y la traza del historial.
            </p>
          )}
          {estimarTarget && (
            <PanelMargenVivo venta={ventaAtomosDe(estimarTarget)}
              costo={estimarCosto ?? 0} />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Costo estimado (TOTAL) <span className="text-red-500">*</span></span>
              <InputExpresion valor={estimarCosto} onValor={setEstimarCosto} enPesos
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Días del equipo <span className="text-gray-400 font-normal">(opcional, referencia)</span></span>
              <InputExpresion valor={estimarDias} onValor={setEstimarDias}
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
          </div>
          <p className="text-xs text-amber-800 bg-amber-50 rounded px-2.5 py-1.5">
            El costo se carga como TOTAL — el panel no almacena tarifas ni salarios (dato personal).
            Los días son del EQUIPO completo, sin nombres. Si necesitás describir la composición,
            usá la nota del cierre — y ojo: nombrar a UNA sola persona junto a los días y el costo
            revela su tarifa.
          </p>
          {estimarTarget?.estado === 'estimada' && (
            <input value={estimarMotivo} onChange={e => setEstimarMotivo(e.target.value)}
              placeholder="Motivo de la re-estimación (obligatorio)…"
              className="w-full px-3 py-2 border border-amber-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-300" />
          )}
        </div>
      </Modal>

      {/* ── Modal P2-4: cerrar con costo real ── */}
      <Modal isOpen={cerrarDTarget !== null} onClose={() => setCerrarDTarget(null)}
        title={`Cerrar con costo real — ${cerrarDTarget?.contratista_nombre ?? ''}`}
        actions={[
          { label: 'Volver', onClick: () => setCerrarDTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Cerrando…' : 'Cerrar administración directa', onClick: cerrarDirecta, variant: 'primary',
            loading: aplicando, disabled: !(cerrarCostoReal !== undefined && cerrarCostoReal >= 0),
          },
        ]}>
        <div className="space-y-3">
          {cerrarDTarget?.preliquidacion && (
            <p className="text-sm text-gray-600">
              Estimado: <span className="font-mono font-semibold">{fmtMoney(cerrarDTarget.preliquidacion.valor_contratista)}</span>
              {cerrarDTarget.dias_equipo !== undefined && <> · {fmtNum(cerrarDTarget.dias_equipo)} días estimados</>}.
              El estimado queda intacto (línea base); el costo REAL pasa al ejecutado y al indicador.
              {cerrarCostoReal !== undefined && cerrarCostoReal >= 0 && (
                <> Diferencia: <span className={`font-mono font-semibold ${cerrarCostoReal > cerrarDTarget.preliquidacion.valor_contratista ? 'text-red-700' : 'text-brand-700'}`}>
                  {fmtMoney(cerrarCostoReal - cerrarDTarget.preliquidacion.valor_contratista)}
                </span></>
              )}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Costo REAL (total) <span className="text-red-500">*</span></span>
              <InputExpresion valor={cerrarCostoReal} onValor={setCerrarCostoReal} enPesos
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-gray-700">Días reales <span className="text-gray-400 font-normal">(opcional)</span></span>
              <InputExpresion valor={cerrarDiasReales} onValor={setCerrarDiasReales}
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
          </div>
          <input value={cerrarNota} onChange={e => setCerrarNota(e.target.value)}
            placeholder="Nota libre (opcional — acá va la composición del equipo si hace falta)…"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
        </div>
      </Modal>

      {/* ── Modal: liquidar asignación (SB6 — gerencia, gate SST) ── */}
      <Modal isOpen={liquidarTarget !== null} onClose={() => setLiquidarTarget(null)}
        title={`${esAnticipada ? 'Liquidación ANTICIPADA' : 'Liquidar asignación'} — ${liquidarTarget?.contratista_nombre ?? ''}`} size="lg"
        actions={[
          { label: 'Volver', onClick: () => setLiquidarTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Liquidando…' : 'Liquidar', onClick: liquidar, variant: 'primary',
            loading: aplicando,
            disabled: gateSst !== true
              || (esAnticipada && !(justifAnticipada.trim() && acuerdoCon.trim())),
          },
        ]}>
        <div className="space-y-3">
          {gateSst === null && <p className="text-xs text-gray-400">Consultando el aval de SST…</p>}
          {gateSst === false && (
            <p className="text-sm text-red-700 bg-red-50 rounded px-2.5 py-1.5">
              Bloqueada: falta el aval de SST (gate "al día" en Verificación de contratistas) — la regla también la rechaza.
            </p>
          )}
          {liquidarTarget && (() => {
            const a = liquidarTarget
            const esCanc = a.estado === 'cancelada'
            // 02-dic: espejo del builder — lo reconocido es el TOTAL CON IVA
            // del desglose (sin_iva/históricos: valor_contratista).
            const reconocido = esCanc ? (a.cancelacion?.incurrido.anticipo ?? 0) : (a.preliquidacion ? totalConIvaDe(a.preliquidacion) : null)
            if (reconocido === null) return (
              <p className="text-sm text-red-700 bg-red-50 rounded px-2.5 py-1.5">
                El desglose de factura de esta preliquidación está incompleto («—») — corrígelo antes de liquidar.
              </p>
            )
            const manoObra = reconocido
            const reemb = totalComprasReembolsos(a.compras_reembolsos)
            // 28-oct: Σ giros vivos — espejo exacto de patchLiquidarAsignacion
            const giro = anticipoTotalDe(a.preliquidacion)
            const totRet = retenciones.reduce((s, r) => s + r.valor, 0)
            const saldo = manoObra + reemb - giro - totRet
            return (
              <div className="text-sm text-gray-700 bg-gray-50 rounded-lg px-3 py-2 space-y-0.5">
                {esCanc && <p className="text-xs text-rose-700">Cierre de asignación CANCELADA — se concilia lo INCURRIDO, no el pactado completo.</p>}
                <p>{esCanc ? 'Incurrido (anticipo)' : 'Mano de obra pactada'}: <span className="font-mono">{fmtMoney(manoObra)}</span>
                  {' '}+ reembolsos <span className="font-mono">{fmtMoney(reemb)}</span>
                  {' '}= <span className="font-mono font-semibold">{fmtMoney(manoObra + reemb)}</span></p>
                <p>− anticipo girado <span className="font-mono">{fmtMoney(giro)}</span>
                  {totRet > 0 && <> − retenciones <span className="font-mono">{fmtMoney(totRet)}</span></>}</p>
                <p className={`font-semibold ${saldo < 0 ? 'text-red-700' : 'text-brand-700'}`}>
                  SALDO A PAGAR: <span className="font-mono">{fmtMoney(saldo)}</span>
                  {saldo < 0 && ' — pagado de más (sobre-giro, visible y jamás recortado)'}
                </p>
                {a.preliquidacion?.ajuste_pendiente_liquidacion && (
                  <p className="text-xs text-amber-700">Reconoce el ajuste de ejecución pendiente (queda snapshot en la liquidación).</p>
                )}
              </div>
            )
          })()}
          <div>
            <p className="text-xs font-medium text-gray-600 mb-1">Retenciones (moldeables — concepto libre)</p>
            {retenciones.map((r, i) => (
              <p key={i} className="text-xs text-gray-600 flex justify-between">
                <span>{r.concepto}</span>
                <span className="font-mono">{fmtMoney(r.valor)}
                  <button onClick={() => setRetenciones(rs => rs.filter((_, j) => j !== i))} className="ml-2 text-red-500">✕</button>
                </span>
              </p>
            ))}
            <div className="flex gap-2 mt-1">
              <input value={retConcepto} onChange={e => setRetConcepto(e.target.value)} placeholder="Concepto…"
                className="flex-1 px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
              <InputExpresion valor={retValor} onValor={setRetValor} enPesos
                className="w-32 px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs text-right font-mono" />
              <button onClick={() => {
                if (retConcepto.trim() && retValor !== undefined && retValor > 0) {
                  setRetenciones(rs => [...rs, { concepto: retConcepto.trim(), valor: retValor }])
                  setRetConcepto(''); setRetValor(undefined)
                }
              }} className="text-xs px-2.5 py-1.5 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50">＋</button>
            </div>
          </div>
          {esAnticipada && (
            <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50/60 p-2.5">
              <p className="text-xs text-amber-800">
                ANTICIPADA: se paga al contratista ANTES de cobrar — exige acuerdo con Gerencia de Proyectos.
              </p>
              <input value={justifAnticipada} onChange={e => setJustifAnticipada(e.target.value)}
                placeholder="Justificación (obligatoria)…"
                className="w-full px-2.5 py-1.5 border border-amber-300 rounded-lg text-xs" />
              <input value={acuerdoCon} onChange={e => setAcuerdoCon(e.target.value)}
                placeholder="Acuerdo con (quién de Gerencia de Proyectos)…"
                className="w-full px-2.5 py-1.5 border border-amber-300 rounded-lg text-xs" />
            </div>
          )}
          <input value={obsLiq} onChange={e => setObsLiq(e.target.value)}
            placeholder="Observaciones (opcional)…"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
        </div>
      </Modal>
    </div>
  )
}
