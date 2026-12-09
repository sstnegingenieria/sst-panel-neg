// Módulo Compras · C2/OC2 — Órdenes de compra (UI de la ficha).
//
// Documento de EJECUCIÓN (costo operativo, jamás venta/utilidad). La crea un
// operativo de proyectos con la cotización del proveedor adjunta. OC2
// (oct-2026): la aprobación previa se reemplazó por la REVISIÓN de Gestión
// Administrativa — emitir la manda DIRECTO a la cola de Marcela (bandeja de
// Órdenes de compra, donde vive la pantalla de revisión); si la devuelve,
// vuelve AQUÍ al creador con el motivo, editable y re-enviable sin quemar
// consecutivo nuevo. El consecutivo OC-YYYY-NNN se asigna al EMITIR
// (contigüidad ISO — patrón SOL/VIS/COT/PRY: preservado ante fallo).
//
// Roles (types/sigp/permisos.ts, alineados con firestore.rules):
// - puedeCrearOcUI: crea/edita/emite/anula sus borradores y emitidas; el
//   CREADOR edita y re-envía sus devueltas.
// - puedeRevisarOcUI: anula revisadas (la revisión misma vive en la bandeja).
// - apruebaOcUI: LEGACY — solo anular las `aprobada` del régimen anterior.
// - veOcUI: lectura (además gerencia_administrativa + gestion_integral).
import { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import type { ChangeEvent } from 'react'
import {
  collection, query, where, getDocs, getDoc, addDoc, updateDoc, doc, arrayUnion, deleteField, Timestamp,
} from 'firebase/firestore'
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { db, storage } from '../../../firebase/config'
import { useAuth } from '../../../contexts/AuthContext'
import { useConsecutivo } from '../../../hooks/sigp/useConsecutivo'
import { toast } from '../../shared/Toast'
import { importarModulo, ErrorVersionNueva } from '../../../utils/cargaPerezosa'
import Modal from '../../shared/Modal'
import TextField from '../../shared/TextField'
import SelectField from '../../shared/SelectField'
import InputExpresion from '../cotizaciones/InputExpresion'
import { fmtMoney } from '../../../utils/sigp/formato'
import {
  ESTADO_OC_LABEL, ESTADO_OC_COLOR,
  valorLineaDe, subtotalDe, ivaTotalDe, totalConIvaDe, validarOcParaEmitir,
  construirSnapshotProveedor, indiceContactoEnSnapshot, puedeEditarOc, pdfDescargable, pdfMarcado,
  IVA_PCT_OPCIONES, IVA_PCT_DEFAULT,
} from '../../../types/sigp/ordenCompra'
import { contactosDe, etiquetaContacto } from '../../../types/sigp/proveedor'
import { CONFIG_EMPRESA_DOC, faltantesConfigEmpresa } from '../../../types/sigp/configEmpresa'
import type { ConfigEmpresa } from '../../../types/sigp/configEmpresa'
import { puedeCrearOcUI, apruebaOcUI, puedeRevisarOcUI, veOcUI } from '../../../types/sigp/permisos'
import type { OrdenCompra, LineaOrdenCompra, DespachoOC, CondicionesOC } from '../../../types/sigp/ordenCompra'
import type { Proveedor, ContactoProveedor } from '../../../types/sigp/proveedor'
import type { Proyecto } from '../../../types/sigp/proyecto'

const MAX_ARCHIVO_BYTES = 10 * 1024 * 1024

/** PDF o imagen, <10MB — mismo criterio que Compras C1 (Proveedores). */
function archivoValido(file: File): boolean {
  const esPdfOImagen = file.type === 'application/pdf' || file.type.startsWith('image/')
  if (!esPdfOImagen) { toast('El archivo debe ser un PDF o una imagen', 'error'); return false }
  if (file.size > MAX_ARCHIVO_BYTES) { toast('El archivo no puede superar 10MB', 'error'); return false }
  return true
}

function extensionDe(file: File): string {
  const partes = file.name.split('.')
  return partes.length > 1 ? partes[partes.length - 1] : 'dat'
}

const fFecha = (t?: { toDate?: () => Date }) =>
  t?.toDate?.()?.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) ?? '—'

/** Línea del formulario — cantidad/valor_unitario sin confirmar aún (InputExpresion). */
interface LineaForm {
  descripcion: string
  codigo: string
  unidad: string
  iva_pct: number
  cantidad?: number
  valor_unitario?: number
}

const lineaFormVacia = (): LineaForm => ({
  descripcion: '', codigo: '', unidad: '', iva_pct: IVA_PCT_DEFAULT,
  cantidad: undefined, valor_unitario: undefined,
})

/** Convierte las líneas del formulario a LineaOrdenCompra[] con valor derivado
 *  (valor = SIN IVA; el IVA vive por línea en iva_pct). */
function lineasDe(form: LineaForm[]): LineaOrdenCompra[] {
  return form
    .filter(l => l.descripcion.trim() || l.cantidad || l.valor_unitario)
    .map(l => ({
      descripcion: l.descripcion.trim(),
      ...(l.codigo.trim() ? { codigo: l.codigo.trim() } : {}),
      unidad: l.unidad.trim(),
      iva_pct: l.iva_pct,
      cantidad: l.cantidad ?? 0,
      valor_unitario: l.valor_unitario ?? 0,
      valor: valorLineaDe(l.cantidad ?? 0, l.valor_unitario ?? 0),
    }))
}

interface Props {
  proyecto: Proyecto
  reload?: () => Promise<void>
}

export default function OrdenesCompraProyecto({ proyecto, reload }: Props) {
  const { user } = useAuth()
  // Tanda 5 · #4: un proyecto CERRADO no admite órdenes nuevas (cierra el
  // hueco de que C2 no recibía el solo-lectura del bloque de cierre) — y el
  // buscador de la bandeja solo ofrece proyectos donde crear ES posible,
  // para que el atajo no lleve a otro callejón.
  const proyectoCerrado = proyecto.estado === 'cerrado' || proyecto.estado === 'cancelado'
  const puedeCrear = puedeCrearOcUI(user?.rol) && !proyectoCerrado
  // LEGACY (régimen anterior): solo para ANULAR las OCs que siguen en `aprobada`.
  const puedeAprobar = apruebaOcUI(user?.rol)
  const puedeRevisar = puedeRevisarOcUI(user?.rol)
  const esAdminUi = user?.rol === 'admin'
  const { obtener } = useConsecutivo()
  // Patrón SOL/VIS/COT/PRY: el consecutivo, si ya se consumió al emitir y el
  // guardado posterior falló, se preserva por OC — el reintento lo reutiliza
  // en vez de quemar otro número.
  const pendientesRef = useRef<Record<string, string>>({})

  const [ordenes, setOrdenes] = useState<OrdenCompra[]>([])
  const [loading, setLoading] = useState(true)
  const [aplicandoId, setAplicandoId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const snap = await getDocs(query(collection(db, 'ordenes_compra'), where('proyecto_id', '==', proyecto.id)))
      const datos = snap.docs.map(d => ({ id: d.id, ...d.data() }) as OrdenCompra)
      datos.sort((a, b) => (b.fecha_creacion?.toMillis?.() ?? 0) - (a.fecha_creacion?.toMillis?.() ?? 0))
      setOrdenes(datos)
    } catch {
      toast('Error al cargar las órdenes de compra', 'error')
    } finally { setLoading(false) }
  }, [proyecto.id])

  useEffect(() => { if (veOcUI(user?.rol)) load() }, [load, user?.rol])

  // ═══════════════════════════════════════════════════════════════════════
  // MODAL — Nueva / Editar orden de compra
  // ═══════════════════════════════════════════════════════════════════════
  const [formOpen, setFormOpen] = useState(false)
  const [formTarget, setFormTarget] = useState<OrdenCompra | null>(null)   // null = creando
  const [proveedoresActivos, setProveedoresActivos] = useState<Proveedor[]>([])
  const [proveedorId, setProveedorId] = useState('')
  const [lineasForm, setLineasForm] = useState<LineaForm[]>([lineaFormVacia()])
  const [guardando, setGuardando] = useState(false)

  const proveedorSeleccionado = proveedoresActivos.find(p => p.id === proveedorId)
  const [contactoIdx, setContactoIdx] = useState(0)
  const [proveedorEdicion, setProveedorEdicion] = useState<Proveedor | null>(null)
  const lineasFormDerivadas = lineasDe(lineasForm)
  const subtotalForm = subtotalDe(lineasFormDerivadas)
  const ivaForm = ivaTotalDe(lineasFormDerivadas)
  const totalForm = subtotalForm + ivaForm

  // Tanda 5 · #4 — aterrizaje desde la bandeja: `?oc=crear` hace scroll a
  // esta sección y abre el formulario de crear (el param se consume para que
  // un F5 no lo re-dispare). Patrón `?pendientes=1` del pipeline (§48).
  const seccionRef = useRef<HTMLDivElement>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  // 19-oct: deep-link a la bandeja — "que un párrafo explique dónde queda
  // algo no es navegación" (Giovanny trabado buscando cómo validar la 008).
  const navigate = useNavigate()
  const ocParamRef = useRef(false)
  useEffect(() => {
    if (ocParamRef.current || searchParams.get('oc') !== 'crear') return
    ocParamRef.current = true
    seccionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    if (puedeCrear) void abrirCrear()
    const next = new URLSearchParams(searchParams)
    next.delete('oc')
    setSearchParams(next, { replace: true })
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps

  const abrirCrear = async () => {
    setFormTarget(null)
    setProveedorId('')
    setContactoIdx(0)
    setProveedorEdicion(null)
    setLineasForm([lineaFormVacia()])
    setFormOpen(true)
    try {
      const snap = await getDocs(query(collection(db, 'proveedores'), where('estado', '==', 'activo')))
      setProveedoresActivos(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Proveedor)
        .sort((a, b) => a.razon_social.localeCompare(b.razon_social, 'es', { sensitivity: 'base' })))
    } catch {
      toast('Error al cargar los proveedores activos', 'error')
      setProveedoresActivos([])
    }
  }

  const abrirEditar = (oc: OrdenCompra) => {
    setFormTarget(oc)
    setProveedorId(oc.proveedor_id)
    setContactoIdx(0)
    setProveedorEdicion(null)
    setProveedoresActivos([{
      id: oc.proveedor_id, identificacion: oc.proveedor_snapshot?.identificacion ?? '',
      razon_social: oc.proveedor_snapshot?.razon_social ?? '—',
    } as Proveedor])
    // dic-2026 — editar un borrador permite RE-ELEGIR el contacto (y
    // re-congela). Lectura puntual del doc público del proveedor; si falla,
    // el snapshot congelado queda intacto (degradación silenciosa).
    void (async () => {
      try {
        const s = await getDoc(doc(db, 'proveedores', oc.proveedor_id))
        if (!s.exists()) return
        const p = { id: s.id, ...s.data() } as Proveedor
        setProveedorEdicion(p)
        setContactoIdx(indiceContactoEnSnapshot(contactosDe(p), oc.proveedor_snapshot))
      } catch { /* sin lectura: no se ofrece re-elegir */ }
    })()
    setLineasForm((oc.lineas ?? []).length
      ? oc.lineas.map(l => ({
          descripcion: l.descripcion,
          codigo: l.codigo ?? '',
          unidad: l.unidad ?? '',
          iva_pct: l.iva_pct ?? IVA_PCT_DEFAULT,
          cantidad: l.cantidad,
          valor_unitario: l.valor_unitario,
        }))
      : [lineaFormVacia()])
    setFormOpen(true)
  }

  const agregarLinea = () => setLineasForm(prev => [...prev, lineaFormVacia()])
  const quitarLinea = (i: number) => setLineasForm(prev => prev.filter((_, idx) => idx !== i))
  const patchLinea = (i: number, patch: Partial<LineaForm>) =>
    setLineasForm(prev => prev.map((l, idx) => idx === i ? { ...l, ...patch } : l))

  const puedeGuardarForm = proveedorId !== ''

  // dic-2026 — contactos del proveedor (migración perezosa vía contactosDe).
  // Crear: del proveedor seleccionado. Editar: del doc leído al abrir.
  const proveedorContactos = formTarget ? proveedorEdicion : proveedorSeleccionado
  const contactosForm: ContactoProveedor[] = proveedorContactos ? contactosDe(proveedorContactos) : []
  const snapshotReelegido = (() => {
    if (!formTarget || !proveedorEdicion || contactosForm.length < 2) return null
    const nuevo = construirSnapshotProveedor(proveedorEdicion, contactosForm[contactoIdx])
    const viejo = formTarget.proveedor_snapshot
    const igual = (nuevo.contacto_nombre ?? '') === (viejo?.contacto_nombre ?? '')
      && (nuevo.contacto_telefono ?? '') === (viejo?.contacto_telefono ?? '')
      && (nuevo.contacto_correo ?? '') === (viejo?.contacto_correo ?? '')
      && (nuevo.contacto_ciudad ?? '') === (viejo?.contacto_ciudad ?? '')
    return igual ? null : nuevo
  })()

  const guardarForm = async () => {
    if (!puedeGuardarForm || !proveedorSeleccionado) return
    setGuardando(true)
    try {
      const lineas = lineasDe(lineasForm)
      // OC1: el valor_total de las órdenes nuevas es el TOTAL CON IVA
      // (subtotal + IVA por línea) — mejora el prefill de la compra (C3).
      const valorTotal = totalConIvaDe(lineas)
      const ahora = Timestamp.now()
      if (formTarget) {
        // Editar (borrador, o rechazada POR SU CREADOR — la regla también lo
        // exige): líneas + total.
        await updateDoc(doc(db, 'ordenes_compra', formTarget.id), {
          lineas, valor_total: valorTotal, fecha_actualizacion: ahora,
          // dic-2026: re-congela el contacto elegido SOLO si cambió (los
          // borradores que no se tocan conservan su snapshot byte-idéntico).
          ...(snapshotReelegido ? { proveedor_snapshot: snapshotReelegido } : {}),
        })
        toast('Orden de compra actualizada')
      } else {
        await addDoc(collection(db, 'ordenes_compra'), {
          consecutivo: '',
          proyecto_id: proyecto.id,
          proyecto_consecutivo: proyecto.consecutivo,
          proveedor_id: proveedorSeleccionado.id,
          // Whitelist (identidad + contacto del doc PÚBLICO) — los datos
          // bancarios del sub-doc privado JAMÁS entran al snapshot.
          // dic-2026: congela el contacto ELEGIDO (default = predeterminado).
          proveedor_snapshot: construirSnapshotProveedor(proveedorSeleccionado, contactosForm[contactoIdx]),
          lineas, valor_total: valorTotal,
          cotizacion_proveedor_url: '',
          estado: 'borrador',
          creada_por: user?.uid ?? '',
          historial: [{ de: null, a: 'borrador', por: user?.uid ?? '', fecha: ahora }],
          fecha_creacion: ahora,
        })
        toast('Orden de compra creada — borrador')
      }
      setFormOpen(false)
      await load()
      await reload?.()
    } catch {
      toast('Error al guardar la orden de compra (verifica tu rol)', 'error')
    } finally { setGuardando(false) }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // MODAL — Cotización del proveedor (Storage)
  // ═══════════════════════════════════════════════════════════════════════
  const [cotizacionTarget, setCotizacionTarget] = useState<OrdenCompra | null>(null)
  const [cotizacionFile, setCotizacionFile] = useState<File | null>(null)
  const [subiendoCotizacion, setSubiendoCotizacion] = useState(false)

  const onArchivoCotizacion = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null
    if (!f) { setCotizacionFile(null); return }
    if (archivoValido(f)) setCotizacionFile(f)
    else { setCotizacionFile(null); e.target.value = '' }
  }

  const subirCotizacion = async () => {
    if (!cotizacionTarget || !cotizacionFile) return
    setSubiendoCotizacion(true)
    try {
      const path = `ordenes_compra/${cotizacionTarget.id}/cotizacion/${crypto.randomUUID()}.${extensionDe(cotizacionFile)}`
      const snap = await uploadBytes(ref(storage, path), cotizacionFile)
      const url = await getDownloadURL(snap.ref)
      await updateDoc(doc(db, 'ordenes_compra', cotizacionTarget.id), {
        cotizacion_proveedor_url: url, fecha_actualizacion: Timestamp.now(),
      })
      toast('Cotización del proveedor adjuntada')
      setCotizacionTarget(null)
      setCotizacionFile(null)
      await load()
    } catch {
      toast('Error al subir la cotización', 'error')
    } finally { setSubiendoCotizacion(false) }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // Emitir — consecutivo al materializar, preservado ante fallo
  // ═══════════════════════════════════════════════════════════════════════
  const obtenerConsecutivoOC = async (ocId: string) => {
    if (pendientesRef.current[ocId]) return pendientesRef.current[ocId]
    const c = await obtener('OC')
    pendientesRef.current[ocId] = c
    return c
  }

  // OC1: la emisión captura el despacho (ENTREGAR EN — dato de la orden),
  // las condiciones (forma de pago obligatoria; fecha límite de radicación y
  // tiempo de entrega variables por orden) y la referencia de la cotización.
  const [emitirTarget, setEmitirTarget] = useState<OrdenCompra | null>(null)
  const [despachoForm, setDespachoForm] = useState({ direccion: '', contacto: '', telefono: '', fecha_despacho: '' })
  const [condForm, setCondForm] = useState({ forma_pago: '', tiempo_entrega: '', fecha_limite_radicacion: '' })
  const [refCotizacion, setRefCotizacion] = useState('')

  const abrirEmitir = (oc: OrdenCompra) => {
    setDespachoForm({
      direccion: oc.despacho?.direccion ?? '',
      contacto: oc.despacho?.contacto ?? '',
      telefono: oc.despacho?.telefono ?? '',
      fecha_despacho: oc.despacho?.fecha_despacho ?? '',
    })
    setCondForm({
      forma_pago: oc.condiciones?.forma_pago ?? '',
      tiempo_entrega: oc.condiciones?.tiempo_entrega ?? '',
      fecha_limite_radicacion: oc.condiciones?.fecha_limite_radicacion ?? '',
    })
    setRefCotizacion(oc.cotizacion_referencia ?? '')
    setEmitirTarget(oc)
  }

  const despachoDeForm = (): DespachoOC => ({
    direccion: despachoForm.direccion.trim(),
    contacto: despachoForm.contacto.trim(),
    telefono: despachoForm.telefono.trim(),
    ...(despachoForm.fecha_despacho.trim() ? { fecha_despacho: despachoForm.fecha_despacho.trim() } : {}),
  })
  const condicionesDeForm = (): CondicionesOC => ({
    forma_pago: condForm.forma_pago.trim(),
    ...(condForm.tiempo_entrega.trim() ? { tiempo_entrega: condForm.tiempo_entrega.trim() } : {}),
    ...(condForm.fecha_limite_radicacion.trim() ? { fecha_limite_radicacion: condForm.fecha_limite_radicacion.trim() } : {}),
  })

  const emitirValido = emitirTarget
    ? Object.keys(validarOcParaEmitir({ ...emitirTarget, despacho: despachoDeForm(), condiciones: condicionesDeForm() })).length === 0
    : false

  const confirmarEmision = async () => {
    const oc = emitirTarget
    if (!oc) return
    const despacho = despachoDeForm()
    const condiciones = condicionesDeForm()
    const errores = validarOcParaEmitir({ ...oc, despacho, condiciones })
    if (Object.keys(errores).length) { toast(Object.values(errores)[0], 'error'); return }
    // OC2 — RE-ENVÍO tras devolución: la vuelta conserva su consecutivo (la
    // re-emisión es una vuelta del documento, no un documento nuevo) y
    // limpia el rechazo vigente; el historial cuenta cada vuelta.
    const esReenvio = oc.estado === 'rechazada'
    setAplicandoId(oc.id)
    try {
      const consecutivo = esReenvio ? oc.consecutivo : await obtenerConsecutivoOC(oc.id)
      const ahora = Timestamp.now()
      await updateDoc(doc(db, 'ordenes_compra', oc.id), {
        estado: 'emitida',
        consecutivo,
        despacho,
        condiciones,
        ...(esReenvio ? { rechazo: deleteField() } : {}),
        ...(refCotizacion.trim() ? { cotizacion_referencia: refCotizacion.trim() } : {}),
        fecha_actualizacion: ahora,
        historial: arrayUnion({
          de: esReenvio ? 'rechazada' : 'borrador', a: 'emitida', por: user?.uid ?? '', fecha: ahora,
          motivo: esReenvio ? 'Re-enviada a revisión tras la devolución' : `Emitida — ${consecutivo} asignado`,
        }),
      })
      delete pendientesRef.current[oc.id]
      toast(esReenvio ? `${consecutivo} re-enviada a revisión` : `${consecutivo} emitida`)
      setEmitirTarget(null)
      await load()
      await reload?.()
    } catch {
      toast('Error al emitir la orden de compra — el consecutivo se conserva para reintentar', 'error')
    } finally { setAplicandoId(null) }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // Descargar PDF (DC-FT-OC-19) — on-demand desde que existe con consecutivo.
  // OC2: en emitida/rechazada sale con MARCA DE AGUA de pendiente de
  // revisión (consultable, no entregable); revisada/aprobada/comprada limpio.
  // ═══════════════════════════════════════════════════════════════════════
  const [descargandoId, setDescargandoId] = useState<string | null>(null)

  const descargarPdf = async (oc: OrdenCompra) => {
    setDescargandoId(oc.id)
    try {
      const { cargarAssetsPdf, generarPdfOrdenCompra } = await importarModulo(() => import('../../../utils/sigp/ordenCompraPdf'))
      // Firmante = CREADOR de la orden (nombre/cargo/correo/celular de users).
      let firmante: { nombre: string; cargo?: string; correo?: string; celular?: string } = { nombre: '—' }
      try {
        const u = await getDoc(doc(db, 'users', oc.creada_por))
        const d = u.data()
        if (d) firmante = {
          nombre: (d.nombre as string) || (d.email as string) || '—',
          cargo: (d.cargo as string) || undefined,
          correo: (d.email as string) || undefined,
          celular: ((d.celular ?? d.telefono) as string) || undefined,
        }
      } catch { /* sin perfil legible: firma con nombre — */ }
      // configuracion/empresa — bloque RADICACIÓN + pie. Sin config: se omite
      // el bloque y se advierte (los datos se editan en Gestión Administrativa).
      let empresa: ConfigEmpresa | null = null
      try {
        const e = await getDoc(doc(db, 'configuracion', CONFIG_EMPRESA_DOC))
        if (e.exists()) empresa = e.data() as ConfigEmpresa
      } catch { /* sin lectura: degrada igual que sin config */ }
      if (faltantesConfigEmpresa(empresa).length) {
        toast('Faltan datos de empresa (configuración): el bloque de radicación saldrá incompleto', 'info')
      }
      const pdf = await generarPdfOrdenCompra({
        consecutivo: oc.consecutivo,
        proyectoConsecutivo: oc.proyecto_consecutivo,
        fecha: oc.revision?.fecha?.toDate?.() ?? oc.fecha_aprobacion?.toDate?.() ?? oc.fecha_creacion?.toDate?.() ?? new Date(),
        proveedor: {
          razonSocial: oc.proveedor_snapshot?.razon_social ?? '—',
          identificacion: oc.proveedor_snapshot?.identificacion ?? '—',
          tipoIdentificacion: oc.proveedor_snapshot?.tipo_identificacion,
          contactoNombre: oc.proveedor_snapshot?.contacto_nombre,
          contactoTelefono: oc.proveedor_snapshot?.contacto_telefono,
          contactoCorreo: oc.proveedor_snapshot?.contacto_correo,
        },
        lineas: oc.lineas ?? [],
        valorTotal: oc.valor_total,
        despacho: oc.despacho,
        condiciones: oc.condiciones,
        cotizacionReferencia: oc.cotizacion_referencia,
        firmante,
        empresa,
        // OC2 — la tinta del régimen nuevo: pendiente de revisión = marcado.
        marcado: pdfMarcado(oc.estado),
      }, await cargarAssetsPdf())
      const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/pdf' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `${oc.consecutivo} - Orden de compra ${oc.proveedor_snapshot?.razon_social ?? ''}.pdf`.replace(/[\\/:*?"<>|]/g, '')
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch (e) {
      if (e instanceof ErrorVersionNueva) return   // el aviso accionable ya salió
      console.error('Error generando el PDF de la orden de compra:', e)
      toast('No se pudo generar el documento', 'error')
    } finally { setDescargandoId(null) }
  }

  // (OC2: el flujo de APROBAR se retiró — el gate es la revisión de Gestión
  //  Administrativa y vive en la bandeja de Órdenes de compra, su cola de
  //  trabajo. `aprobada` quedó como estado legacy de solo-salida.)

  // ═══════════════════════════════════════════════════════════════════════
  // Anular — motivo obligatorio
  // ═══════════════════════════════════════════════════════════════════════
  const [anularTarget, setAnularTarget] = useState<OrdenCompra | null>(null)
  const [anularMotivo, setAnularMotivo] = useState('')

  const anular = async () => {
    if (!anularTarget || !anularMotivo.trim()) return
    setAplicandoId(anularTarget.id)
    try {
      const ahora = Timestamp.now()
      await updateDoc(doc(db, 'ordenes_compra', anularTarget.id), {
        estado: 'anulada',
        fecha_actualizacion: ahora,
        historial: arrayUnion({
          de: anularTarget.estado, a: 'anulada', por: user?.uid ?? '', fecha: ahora,
          motivo: anularMotivo.trim(),
        }),
      })
      toast('Orden de compra anulada')
      setAnularTarget(null)
      setAnularMotivo('')
      delete pendientesRef.current[anularTarget.id]
      await load()
      await reload?.()
    } catch {
      toast('Error al anular la orden de compra (verifica tu rol)', 'error')
    } finally { setAplicandoId(null) }
  }

  if (!veOcUI(user?.rol)) return null

  const motivoAnulacion = (oc: OrdenCompra) =>
    [...oc.historial].reverse().find(h => h.a === 'anulada')?.motivo

  return (
    <div ref={seccionRef} id="seccion-ordenes-compra" className="bg-white rounded-lg border border-gray-200 shadow-sm p-5 scroll-mt-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-semibold text-gray-800">Órdenes de compra</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Compras · C2 — costo operativo con proveedor. Nace en borrador; el consecutivo OC se
            asigna al emitir, con la cotización del proveedor ya adjunta.
          </p>
        </div>
        {proyectoCerrado && puedeCrearOcUI(user?.rol) && (
          <p className="text-xs text-gray-400 flex-shrink-0">
            Proyecto {proyecto.estado === 'cancelado' ? 'cancelado' : 'cerrado'} — no admite órdenes nuevas.
          </p>
        )}
        {puedeCrear && (
          <button onClick={abrirCrear}
            className="text-xs px-3 py-1.5 rounded-lg font-medium border border-brand-300 text-brand-700 hover:bg-brand-50 flex-shrink-0">
            ＋ Nueva orden de compra
          </button>
        )}
      </div>

      {loading ? (
        <p className="mt-4 text-sm text-gray-400 text-center py-4">Cargando…</p>
      ) : ordenes.length === 0 ? (
        <p className="mt-4 text-sm text-gray-400 text-center py-4">Aún no hay órdenes de compra para este proyecto.</p>
      ) : (
        <div className="mt-4 divide-y divide-gray-100 border border-gray-100 rounded-lg">
          {ordenes.map(oc => {
            const aplicando = aplicandoId === oc.id
            // Gating del botón: solo líneas + cotización adjunta. El despacho y
            // la forma de pago se capturan EN el modal de emisión — sus errores
            // no deshabilitan el botón que abre ese modal.
            const erroresEmitir = oc.estado === 'borrador'
              ? Object.fromEntries(Object.entries(validarOcParaEmitir(oc))
                  .filter(([k]) => !k.startsWith('despacho_') && k !== 'forma_pago'))
              : {}
            const puedeEmitir = Object.keys(erroresEmitir).length === 0

            return (
              <div key={oc.id} className="px-3 py-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-gray-800">
                    {oc.consecutivo || 'sin código · borrador'}
                  </span>
                  <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${ESTADO_OC_COLOR[oc.estado]}`}>
                    {ESTADO_OC_LABEL[oc.estado]}
                  </span>
                  {(oc.salvedad_aprobacion || oc.revision?.salvedad) && (
                    <span
                      className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800"
                      title={oc.salvedad_aprobacion
                        ? `Aprobación con salvedad: ${oc.salvedad_aprobacion}`
                        : `Revisión con salvedad: ${oc.revision?.salvedad}`}>
                      Salvedad
                    </span>
                  )}
                  <span className="text-sm text-gray-600">{oc.proveedor_snapshot?.razon_social ?? '—'}</span>
                  <span className="ml-auto font-mono text-sm font-semibold text-gray-800">{fmtMoney(oc.valor_total)}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400">
                  <span>Creada el {fFecha(oc.fecha_creacion)}</span>
                  {oc.cotizacion_proveedor_url && (
                    <a href={oc.cotizacion_proveedor_url} target="_blank" rel="noreferrer"
                      className="text-brand-700 underline underline-offset-2 font-medium">ver cotización</a>
                  )}
                  {oc.estado === 'anulada' && motivoAnulacion(oc) && (
                    <span className="text-red-600">Motivo de anulación: {motivoAnulacion(oc)}</span>
                  )}
                  {oc.estado === 'emitida' && (
                    <span>En cola de revisión de Gestión Administrativa — el botón «{puedeRevisarOcUI(user?.rol) ? 'Ir a revisar' : 'Ver en la bandeja'} →» abre la bandeja con esta OC resaltada.</span>
                  )}
                  {oc.estado === 'revisada' && oc.revision && (
                    <span className="text-emerald-700">
                      Revisada el {fFecha(oc.revision.fecha)} contra la cotización del proveedor
                      (total leído: {fmtMoney(oc.revision.total_cotizacion_proveedor)}
                      {oc.revision.total_cotizacion_proveedor !== oc.valor_total ? ' — difiere de la orden' : ''})
                    </span>
                  )}
                  {(oc.estado === 'aprobada' || oc.estado === 'comprada') && oc.fecha_aprobacion && (
                    <span>Aprobada el {fFecha(oc.fecha_aprobacion)}</span>
                  )}
                  {oc.estado === 'comprada' && (
                    <>
                      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-brand-100 text-brand-800">
                        Valor real: {oc.valor_real != null ? fmtMoney(oc.valor_real) : '—'}
                      </span>
                      {oc.soporte_compra_url && (
                        <a href={oc.soporte_compra_url} target="_blank" rel="noreferrer"
                          className="text-brand-700 underline underline-offset-2 font-medium">ver soporte</a>
                      )}
                      {oc.fecha_compra && <span>Comprada el {fFecha(oc.fecha_compra)}</span>}
                    </>
                  )}
                </div>
                {oc.estado === 'comprada' && (
                  <p className="text-[11px] text-gray-400">
                    La compra (valor real + soporte) se registra y corrige desde la bandeja de{' '}
                    <span className="font-medium text-gray-500">Órdenes de compra</span> — aquí solo se consulta.
                  </p>
                )}
                {/* OC2 — devolución vigente: el motivo VISIBLE para el creador */}
                {oc.estado === 'rechazada' && oc.rechazo && (
                  <p className="text-xs text-orange-800 bg-orange-50 border border-orange-200 rounded px-2.5 py-1.5">
                    <b>Devuelta por revisión</b> ({fFecha(oc.rechazo.fecha)}): {oc.rechazo.motivo}
                    {' '}— corrige lo señalado y re-envíala (conserva su consecutivo).
                  </p>
                )}

                {/* ── Acciones por estado/rol ── */}
                <div className="flex flex-wrap items-center gap-2">
                  {oc.estado === 'borrador' && puedeCrear && (
                    <>
                      <button onClick={() => abrirEditar(oc)} disabled={aplicando}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                        Editar
                      </button>
                      <button onClick={() => { setCotizacionTarget(oc); setCotizacionFile(null) }} disabled={aplicando}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                        📎 Cotización del proveedor
                      </button>
                      <button onClick={() => abrirEmitir(oc)} disabled={aplicando || !puedeEmitir}
                        title={puedeEmitir ? undefined : Object.values(erroresEmitir).join(' · ')}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-emerald-300 text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 disabled:cursor-not-allowed">
                        {aplicando ? 'Emitiendo…' : 'Emitir →'}
                      </button>
                      <button onClick={() => { setAnularTarget(oc); setAnularMotivo('') }} disabled={aplicando}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50">
                        Anular
                      </button>
                    </>
                  )}
                  {oc.estado === 'emitida' && puedeCrear && (
                    <button onClick={() => { setAnularTarget(oc); setAnularMotivo('') }} disabled={aplicando}
                      className="text-xs px-3 py-1.5 rounded-lg font-medium border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50">
                      Anular
                    </button>
                  )}
                  {/* 19-oct: el botón donde está la frustración — la revisión
                      vive en la bandeja (OC2) y la ficha solo lo DECÍA en
                      prosa; deep-link con la OC resaltada (patrón ?senal=1 /
                      "quitárselo"). Para quien revisa es su acción; para el
                      resto, ver la cola donde espera. */}
                  {oc.estado === 'emitida' && veOcUI(user?.rol) && (
                    <button onClick={() => navigate(`/sigp/ordenes-compra?oc=${oc.id}`)}
                      title="Abre la bandeja de Órdenes de compra con esta OC resaltada — ahí se valida o se devuelve (Gestión Administrativa; GG/admin como respaldo)"
                      className="text-xs px-3 py-1.5 rounded-lg font-medium border border-emerald-300 text-emerald-700 hover:bg-emerald-50">
                      {puedeRevisarOcUI(user?.rol) ? 'Ir a revisar →' : 'Ver en la bandeja →'}
                    </button>
                  )}
                  {/* OC2 — devuelta: el CREADOR la corrige y re-envía (mismo
                      consecutivo); los demás solo la ven. */}
                  {oc.estado === 'rechazada' && puedeEditarOc(oc, user?.uid ?? '', esAdminUi) && !proyectoCerrado && (
                    <>
                      <button onClick={() => abrirEditar(oc)} disabled={aplicando}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                        Editar
                      </button>
                      <button onClick={() => { setCotizacionTarget(oc); setCotizacionFile(null) }} disabled={aplicando}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                        📎 Cotización del proveedor
                      </button>
                      <button onClick={() => abrirEmitir(oc)} disabled={aplicando}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-emerald-300 text-emerald-700 hover:bg-emerald-50 disabled:opacity-40">
                        {aplicando ? 'Re-enviando…' : 'Re-enviar a revisión →'}
                      </button>
                      <button onClick={() => { setAnularTarget(oc); setAnularMotivo('') }} disabled={aplicando}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50">
                        Anular
                      </button>
                    </>
                  )}
                  {oc.estado === 'revisada' && (puedeRevisar || (puedeCrear && oc.creada_por === user?.uid)) && (
                    <button onClick={() => { setAnularTarget(oc); setAnularMotivo('') }} disabled={aplicando}
                      className="text-xs px-3 py-1.5 rounded-lg font-medium border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50">
                      Anular
                    </button>
                  )}
                  {oc.estado === 'aprobada' && puedeAprobar && (
                    <button onClick={() => { setAnularTarget(oc); setAnularMotivo('') }} disabled={aplicando}
                      className="text-xs px-3 py-1.5 rounded-lg font-medium border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50">
                      Anular
                    </button>
                  )}
                  {/* OC2: el documento se descarga desde que existe con
                      consecutivo — en emitida/rechazada sale con la MARCA DE
                      AGUA "pendiente de revisión" (no entregable); validada
                      (o aprobada legacy, o comprada) sale limpio. */}
                  {pdfDescargable(oc.estado) && (
                    <button onClick={() => descargarPdf(oc)} disabled={descargandoId === oc.id}
                      title={pdfMarcado(oc.estado)
                        ? 'Sale con marca de agua "PENDIENTE DE REVISIÓN — NO ENTREGABLE AL PROVEEDOR"' : undefined}
                      className="text-xs px-3 py-1.5 rounded-lg font-medium border border-brand-300 text-brand-700 hover:bg-brand-50 disabled:opacity-50">
                      {descargandoId === oc.id ? 'Generando…'
                        : pdfMarcado(oc.estado) ? '📄 Descargar (marca de revisión)' : '📄 Descargar orden'}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ── Modal: Nueva / Editar orden de compra ─────────────────────── */}
      <Modal
        isOpen={formOpen}
        title={formTarget ? `Editar orden de compra — ${formTarget.consecutivo || 'borrador'}` : 'Nueva orden de compra'}
        onClose={() => setFormOpen(false)}
        size="lg"
        actions={[
          { label: 'Cancelar', onClick: () => setFormOpen(false), variant: 'secondary' },
          {
            label: guardando ? 'Guardando…' : formTarget ? 'Guardar cambios' : 'Crear orden de compra',
            onClick: guardarForm, variant: 'primary', loading: guardando, disabled: !puedeGuardarForm,
          },
        ]}
      >
        <div className="space-y-4">
          <SelectField label="Proveedor" value={proveedorId} onChange={v => { setProveedorId(v); setContactoIdx(0) }}
            required disabled={!!formTarget} placeholder="Selecciona un proveedor activo"
            options={proveedoresActivos.map(p => ({ value: p.id, label: `${p.razon_social} — ${p.identificacion}` }))} />
          {/* dic-2026 — con 0–1 contactos NADA nuevo; con >1 un select ya
              resuelto en el predeterminado (índice 0). La ciudad se VE. */}
          {contactosForm.length > 1 && (
            <SelectField label="Contacto del proveedor" value={String(contactoIdx)}
              onChange={v => setContactoIdx(Number(v))}
              options={contactosForm.map((c, i) => ({
                value: String(i), label: `${etiquetaContacto(c)}${i === 0 ? ' (predeterminado)' : ''}`,
              }))} />
          )}
          {!formTarget && proveedoresActivos.length === 0 && (
            <p className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-1.5">
              No hay proveedores activos — regístralos primero en Compras · Proveedores.
            </p>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-gray-700">Líneas</span>
              <button type="button" onClick={agregarLinea}
                className="text-xs px-2.5 py-1 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 font-medium">
                ＋ Agregar línea
              </button>
            </div>
            <div className="space-y-2">
              {lineasForm.map((l, i) => (
                <div key={i} className="bg-gray-50 rounded-lg p-2 space-y-2">
                  <div className="grid grid-cols-12 gap-2 items-start">
                    <div className="col-span-3">
                      <TextField label={i === 0 ? 'Código' : ''} value={l.codigo}
                        onChange={v => patchLinea(i, { codigo: v })} placeholder="Opcional" />
                    </div>
                    <div className="col-span-8">
                      <TextField label={i === 0 ? 'Descripción' : ''} value={l.descripcion}
                        onChange={v => patchLinea(i, { descripcion: v })} placeholder="Descripción de la línea" />
                    </div>
                    <div className="col-span-1 flex items-end justify-end h-full pb-1">
                      {lineasForm.length > 1 && (
                        <button type="button" onClick={() => quitarLinea(i)}
                          className="text-red-400 hover:text-red-600 text-lg leading-none px-1" title="Quitar línea">✕</button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-12 gap-2 items-start">
                    <div className="col-span-2">
                      <TextField label={i === 0 ? 'Unidad' : ''} value={l.unidad}
                        onChange={v => patchLinea(i, { unidad: v })} placeholder="Und" />
                    </div>
                    <div className="col-span-2">
                      {i === 0 && <label className="text-sm font-medium text-gray-700 block mb-1">Cantidad</label>}
                      <InputExpresion valor={l.cantidad} onValor={v => patchLinea(i, { cantidad: v })}
                        className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
                    </div>
                    <div className="col-span-3">
                      {i === 0 && <label className="text-sm font-medium text-gray-700 block mb-1">Vr. unitario</label>}
                      <InputExpresion valor={l.valor_unitario} onValor={v => patchLinea(i, { valor_unitario: v })} enPesos
                        className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
                    </div>
                    <div className="col-span-2">
                      {i === 0 && <label className="text-sm font-medium text-gray-700 block mb-1">IVA</label>}
                      <select value={l.iva_pct}
                        onChange={e => patchLinea(i, { iva_pct: Number(e.target.value) })}
                        className="w-full text-sm px-2 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-300">
                        {IVA_PCT_OPCIONES.map(p => <option key={p} value={p}>{p}%</option>)}
                      </select>
                    </div>
                    <div className="col-span-3">
                      {i === 0 && <label className="text-sm font-medium text-gray-700 block mb-1">Valor (sin IVA)</label>}
                      <p className="text-sm px-2 py-2 font-mono text-gray-600 text-right">
                        {fmtMoney(valorLineaDe(l.cantidad ?? 0, l.valor_unitario ?? 0))}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {/* OC1: IVA calculado línea a línea y sumado (jamás tarifa sobre el subtotal) */}
            <div className="flex flex-col items-end gap-0.5 pt-1 border-t border-gray-100 text-sm">
              <span className="text-gray-500">Subtotal: <span className="font-mono">{fmtMoney(subtotalForm)}</span></span>
              <span className="text-gray-500">IVA: <span className="font-mono">{fmtMoney(ivaForm)}</span></span>
              <span className="font-semibold text-gray-700">Total: <span className="font-mono">{fmtMoney(totalForm)}</span></span>
            </div>
          </div>
        </div>
      </Modal>

      {/* ── Modal: Cotización del proveedor ───────────────────────────── */}
      <Modal
        isOpen={cotizacionTarget !== null}
        title={`Cotización del proveedor — ${cotizacionTarget?.consecutivo || 'borrador'}`}
        onClose={() => setCotizacionTarget(null)}
        actions={[
          { label: 'Cancelar', onClick: () => setCotizacionTarget(null), variant: 'secondary' },
          {
            label: subiendoCotizacion ? 'Subiendo…' : 'Guardar',
            onClick: subirCotizacion, variant: 'primary', loading: subiendoCotizacion, disabled: !cotizacionFile,
          },
        ]}
      >
        <div className="space-y-3">
          {cotizacionTarget?.cotizacion_proveedor_url && (
            <p className="text-xs text-gray-500">
              Cotización actual:{' '}
              <a href={cotizacionTarget.cotizacion_proveedor_url} target="_blank" rel="noreferrer"
                className="text-brand-700 underline underline-offset-2">ver documento</a>
            </p>
          )}
          <label className="block text-sm">
            <span className="font-medium text-gray-700">
              {cotizacionTarget?.cotizacion_proveedor_url ? 'Reemplazar cotización' : 'Cotización del proveedor'} <span className="text-red-500">*</span>
            </span>
            <input type="file" accept=".pdf,image/*" onChange={onArchivoCotizacion}
              className="mt-1 block w-full text-sm text-gray-600 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-brand-50 file:text-brand-700 file:text-sm file:font-medium hover:file:bg-brand-100" />
          </label>
        </div>
      </Modal>

      {/* ── Modal: Emitir (despacho + condiciones + referencia — OC1) ─── */}
      <Modal
        isOpen={emitirTarget !== null}
        title={`Emitir orden de compra — ${emitirTarget?.proveedor_snapshot?.razon_social ?? ''}`}
        onClose={() => setEmitirTarget(null)}
        size="lg"
        actions={[
          { label: 'Cancelar', onClick: () => setEmitirTarget(null), variant: 'secondary' },
          {
            label: aplicandoId === emitirTarget?.id ? 'Emitiendo…' : 'Emitir →',
            onClick: confirmarEmision, variant: 'primary',
            loading: aplicandoId === emitirTarget?.id, disabled: !emitirValido,
          },
        ]}
      >
        <div className="space-y-4">
          <p className="text-xs text-gray-500">
            Al emitir se asigna el consecutivo OC. Total de la orden:{' '}
            <span className="font-mono font-semibold text-gray-700">{fmtMoney(emitirTarget?.valor_total ?? 0)}</span>
          </p>
          <div>
            <p className="text-xs font-bold text-brand-700 uppercase tracking-wide mb-2">Entregar en (despacho de esta orden)</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <TextField label="Dirección de entrega" required value={despachoForm.direccion}
                  onChange={v => setDespachoForm(f => ({ ...f, direccion: v }))} placeholder="Dónde se despacha esta compra" />
              </div>
              <TextField label="Contacto" required value={despachoForm.contacto}
                onChange={v => setDespachoForm(f => ({ ...f, contacto: v }))} placeholder="Quién recibe" />
              <TextField label="Teléfono" required value={despachoForm.telefono}
                onChange={v => setDespachoForm(f => ({ ...f, telefono: v }))} placeholder="Del contacto" />
              <div className="col-span-2">
                <TextField label="Fecha de despacho" value={despachoForm.fecha_despacho}
                  onChange={v => setDespachoForm(f => ({ ...f, fecha_despacho: v }))} placeholder="Opcional — ej: 5 días hábiles tras la orden" />
              </div>
            </div>
          </div>
          <div>
            <p className="text-xs font-bold text-brand-700 uppercase tracking-wide mb-2">Condiciones</p>
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Forma de pago" required value={condForm.forma_pago}
                onChange={v => setCondForm(f => ({ ...f, forma_pago: v }))} placeholder="Ej: crédito 30 días" />
              <TextField label="Tiempo de entrega" value={condForm.tiempo_entrega}
                onChange={v => setCondForm(f => ({ ...f, tiempo_entrega: v }))} placeholder="Opcional" />
              <TextField label="Fecha límite de radicación" value={condForm.fecha_limite_radicacion}
                onChange={v => setCondForm(f => ({ ...f, fecha_limite_radicacion: v }))} placeholder="Opcional — de la factura" />
              <TextField label="Referencia de la cotización" value={refCotizacion}
                onChange={setRefCotizacion} placeholder="Opcional — ej: CO52090" />
            </div>
          </div>
        </div>
      </Modal>

      {/* ── Modal: Anular (motivo obligatorio) ────────────────────────── */}
      <Modal
        isOpen={anularTarget !== null}
        title={`Anular orden de compra — ${anularTarget?.consecutivo || 'borrador'}`}
        onClose={() => setAnularTarget(null)}
        actions={[
          { label: 'Volver', onClick: () => setAnularTarget(null), variant: 'secondary' },
          {
            label: aplicandoId === anularTarget?.id ? 'Anulando…' : 'Anular',
            onClick: anular, variant: 'danger', loading: aplicandoId === anularTarget?.id, disabled: !anularMotivo.trim(),
          },
        ]}
      >
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            La anulación es un estado terminal — la orden queda archivada con el motivo. No se elimina.
          </p>
          <label className="block text-sm">
            <span className="font-medium text-gray-700">Motivo <span className="text-red-500">*</span></span>
            <textarea value={anularMotivo} onChange={e => setAnularMotivo(e.target.value)} rows={3} autoFocus
              placeholder="Por qué se anula esta orden de compra…"
              className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
          </label>
        </div>
      </Modal>
    </div>
  )
}
