// Módulo Gerencia Administrativa · Bloque 1 — Facturación y Pagos.
//
// Continuación del handoff "enviado a facturación" (F2.1.d). Principio: el
// SIGP REGISTRA y controla — NO ejecuta dinero ni genera factura electrónica
// (eso vive en los sistemas externos del área). Bandeja de proyectos desde el
// handoff en adelante; registrar la factura dispara → 'facturado'.
//
// Roles: gerencia_administrativa OPERA; admin y gerencia_general VEN
// (lectura). Los gestores de proyectos no entran aquí (segregación).
import { useState, useEffect, useCallback, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { collection, getDocs, getDoc, setDoc, doc, updateDoc, arrayUnion, deleteField, query, where, orderBy, Timestamp } from 'firebase/firestore'
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { db, storage } from '../../firebase/config'
import { useAuth } from '../../contexts/AuthContext'
import { toast } from '../../components/shared/Toast'
import { importarModulo, ErrorVersionNueva } from '../../utils/cargaPerezosa'
import Modal from '../../components/shared/Modal'
import InputExpresion from '../../components/sigp/cotizaciones/InputExpresion'
import { fmtMoney } from '../../utils/sigp/formato'
import LiquidacionModal from '../../components/administrativa/LiquidacionModal'
import ConfigEmpresaCard from '../../components/administrativa/ConfigEmpresaCard'
import { LEYENDA_AVAL_FISICO, esAvalFisico, resumenCustodiaFisica } from '../../types/sigp/avalFisico'
import {
  idxRiel, ESTADO_PRY_LABEL, ESTADO_PRY_COLOR,
  SECCIONES_ADMINISTRATIVA, enBandejaAdministrativa,
  enCaminoAdministrativa, ETIQUETA_EN_CAMINO, narrativaAdministrativa,
  enColaVerificacionSst, estadoSstGate, sstGateAlDia, SST_GATE_LABEL, SST_GATE_COLOR,
  completitudCierre, pagoClientePendiente, puedeCerrarseProyecto,
  asignacionesPorAprobar, asignacionesPorGirar, asignacionesPorLiquidar,
  MEDIOS_PAGO, MEDIO_PAGO_LABEL,
  facturasPreviasDelSitio, numeroFacturaEnOtroProyecto,
  diasEnPorFacturar, UMBRAL_POR_FACTURAR_DIAS, avisoFormatoCufe,
  // Facturación PARCIAL (07-nov): la lista como forma canónica
  facturasDe, facturasVivasDe, totalFacturadoDe, facturacionCompletaDe,
  ESTADOS_REGISTRO_FACTURA, patchRegistrarFacturaParcial, patchAnularFacturaDeLista,
} from '../../types/sigp/proyecto'
import { puedeRegistrarFacturaUI, puedeLiquidarUI, puedeCerrarProyectoUI, puedeAprobarPreliquidacionUI, puedeAsignarTareasUI } from '../../types/sigp/permisos'
import { separarSenales, diasSenal, UMBRAL_SENAL_ALCANCE_DIAS } from '../../types/sigp/asignacion'
import { cargarAsignaciones } from '../../utils/sigp/asignaciones'
import { ID_TAREA_SENAL, construirTareaSenal } from '../../types/sigp/tarea'
import type { Proyecto, MedioPago } from '../../types/sigp/proyecto'
import { gateAgregadoDe } from '../../types/sigp/verificacionSst'
import type { VerificacionSst } from '../../types/sigp/verificacionSst'

const fFecha = (t?: { toDate?: () => Date }) =>
  t?.toDate?.()?.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) ?? '—'

type OrdenBandeja = 'reciente' | 'antiguo' | 'cliente'
const ORDEN_KEY = 'sigp.admin.orden'

export default function FacturacionPagos() {
  const { user } = useAuth()
  const puedeRegistrar = puedeRegistrarFacturaUI(user?.rol)
  const [proyectos, setProyectos] = useState<Proyecto[]>([])
  // Cola de señales (29-sep): las de FACTURADOS viven acá como referencia,
  // pero EL QUE OBLIGA es la TAREA (agregado 1: responsable + fecha, patrón
  // de acción correctiva SGI). Detalle lazy por señalado + antigüedad.
  const [senalesFact, setSenalesFact] = useState<{ pid: string; consecutivo: string; asigId: string; contratista: string; dias: number; version: number }[]>([])
  // Bloque 3a: gate SST por proyecto, leído de la proyección verificaciones_sst
  const [gates, setGates] = useState<Record<string, VerificacionSst>>({})
  const [loading, setLoading] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  // registro de factura
  const [target, setTarget] = useState<Proyecto | null>(null)
  const [numero, setNumero] = useState('')
  const [fecha, setFecha] = useState('')
  const [valor, setValor] = useState<number | undefined>(undefined)
  const [cufe, setCufe] = useState('')
  const [adjunto, setAdjunto] = useState<File | null>(null)
  const [aplicando, setAplicando] = useState(false)
  // 08-oct — anular y reemplazar, nunca editar (número y CUFE no se tocan)
  // 07-nov: la anulación es POR FACTURA de la lista (índice elegido en el modal)
  const [anularTarget, setAnularTarget] = useState<Proyecto | null>(null)
  const [anularIndice, setAnularIndice] = useState<number | null>(null)
  const [anularMotivo, setAnularMotivo] = useState('')
  const [notaCredito, setNotaCredito] = useState('')
  // B2 — registro del pago del cliente
  const [pagoTarget, setPagoTarget] = useState<Proyecto | null>(null)
  const [pagoFecha, setPagoFecha] = useState('')
  const [pagoValor, setPagoValor] = useState<number | undefined>(undefined)
  const [pagoMedio, setPagoMedio] = useState<MedioPago>('transferencia')
  const [pagoComprobante, setPagoComprobante] = useState<File | null>(null)
  // B3b — liquidación del contratista
  const puedeLiquidar = puedeLiquidarUI(user?.rol)
  const [liquidacionTarget, setLiquidacionTarget] = useState<Proyecto | null>(null)
  // Bloque final — cierre del proyecto
  const puedeCerrar = puedeCerrarProyectoUI(user?.rol)
  // Bandeja completa: 'todas' (activas) o una de las 7 secciones del ciclo
  const [seccion, setSeccion] = useState<'todas' | 'en_camino' | (typeof SECCIONES_ADMINISTRATIVA)[number]['clave']>('todas')
  const [cierreTarget, setCierreTarget] = useState<Proyecto | null>(null)
  const [notasCierre, setNotasCierre] = useState('')
  const [orden, setOrden] = useState<OrdenBandeja>(() => {
    try {
      const v = localStorage.getItem(ORDEN_KEY)
      return v === 'antiguo' || v === 'cliente' ? v : 'reciente'
    } catch { return 'reciente' }
  })
  const cambiarOrden = (v: OrdenBandeja) => {
    setOrden(v)
    try { localStorage.setItem(ORDEN_KEY, v) } catch { /* preferencia no persistida */ }
  }

  // El cierre tiene DOS gates duros (pago del cliente y saldos de contratista
  // en cero) — el texto de bloqueo dice CUÁL es el que aplica, no siempre el
  // primero (lo atrapó el E2E de la Parte B: decía "pago pendiente" con el
  // pago registrado y un saldo sin pagar).
  const razonCierreBloqueado = (p: Proyecto): string | null => {
    if (puedeCerrarseProyecto(p)) return null
    if (!p.pago_cliente) return 'el pago del cliente sigue pendiente (liquidación anticipada) — regístralo primero'
    return 'hay saldos de contratista sin pagar — regístralos en la ficha, tarjeta del contratista («Registrar pago del saldo»)'
  }

  const cerrarProyecto = async () => {
    // INTEGRIDAD (anticipada, 23-jul): no se cierra con cuenta por cobrar
    // abierta — la regla de Firestore también lo exige.
    if (!cierreTarget || !puedeCerrarseProyecto(cierreTarget)) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      await updateDoc(doc(db, 'proyectos', cierreTarget.id), {
        cierre: {
          fecha: ahora, cerrado_por: user?.uid ?? '',
          ...(notasCierre.trim() ? { notas: notasCierre.trim() } : {}),
        },
        estado: 'cerrado',
        fecha_actualizacion: ahora,
        historial: arrayUnion({
          de: 'liquidado_contratista', a: 'cerrado', por: user?.uid ?? '', ...(user?.nombre ? { por_nombre: user.nombre } : {}), fecha: ahora,
          motivo: 'Cierre formal del proyecto — ciclo administrativo completo (factura · pago · gate SST · liquidación)' +
            (notasCierre.trim() ? ` · Notas: ${notasCierre.trim()}` : ''),
        }),
      })
      toast('Proyecto cerrado — pasa al histórico')
      setCierreTarget(null)
      setNotasCierre('')
      await load()
    } catch {
      toast('Error al cerrar el proyecto', 'error')
    } finally { setAplicando(false) }
  }

  /** PDF de liquidación (documento para el contratista) — desde el registro. */
  const descargarPdfLiquidacion = async (p: Proyecto) => {
    const liq = p.liquidacion
    if (!liq) return
    setAplicando(true)
    try {
      const { cargarAssetsPdf, generarPdfLiquidacion } = await importarModulo(() => import('../../utils/sigp/liquidacionPdf'))
      const pdf = await generarPdfLiquidacion({
        proyectoConsecutivo: p.consecutivo,
        contratistaNombre: p.asignacion?.contratista_nombre ?? '—',
        clienteNombre: p.snapshot.nombre_sitio
          ? `${p.snapshot.cliente} — ${p.snapshot.nombre_sitio}` : p.snapshot.cliente,
        asunto: p.snapshot.asunto,
        fecha: liq.fecha.toDate(),
        gruposAlcance: p.snapshot.alcance.map(g => ({ nombre: g.grupo, items: g.items })),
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
      const a = document.createElement('a')
      a.href = url
      a.download = `${p.consecutivo} - Liquidación ${p.asignacion?.contratista_nombre ?? 'contratista'}.pdf`.replace(/[\\/:*?"<>|]/g, '')
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch (e) {
      if (e instanceof ErrorVersionNueva) return   // el aviso accionable ya salió
      console.error('Error generando la liquidación:', e)
      toast('No se pudo generar el documento', 'error')
    } finally { setAplicando(false) }
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const snap = await getDocs(collection(db, 'proyectos'))
      const todos = snap.docs.map(d => ({ id: d.id, ...d.data() }) as Proyecto)
      // Defensivo: un doc malformado (sin snapshot) no debe tumbar la bandeja.
      // Mapa proactivo (23-jul): además de los 7 momentos de acción, se cargan
      // los proyectos EN CAMINO (preparación/ejecución) como sección
      // informativa — el panel narra TODO el pipeline.
      setProyectos(todos.filter(p => p.snapshot &&
        (enBandejaAdministrativa(p.estado) || enCaminoAdministrativa(p.estado))))
      // Chip del gate SST (solo lectura — el gate lo marca SST en su cola).
      // 28-oct (Parte A): la proyección es POR CONTRATISTA ({pid}__{cid}) —
      // el chip del proyecto muestra el PEOR estado entre sus contratistas
      // vivos (desglose en el tooltip); con uno solo, su doc tal cual (se
      // conservan aval físico/observación). El doc legacy {pid} solo sirve
      // de respaldo PRE-migración y se ignora si trae `migrada_a`.
      const gatesSnap = await getDocs(collection(db, 'verificaciones_sst'))
      const porProyecto: Record<string, VerificacionSst[]> = {}
      const legacy: Record<string, VerificacionSst> = {}
      for (const d of gatesSnap.docs) {
        const v = d.data() as VerificacionSst
        if (d.id.includes('__')) (porProyecto[v.proyecto_id] ??= []).push(v)
        else legacy[d.id] = v
      }
      const efectivos: Record<string, VerificacionSst> = {}
      for (const [pid, docsP] of Object.entries(porProyecto)) {
        const vivas = docsP.filter(x => x.activa !== false)
        if (vivas.length === 1) efectivos[pid] = vivas[0]
        else {
          const ag = gateAgregadoDe(docsP)
          efectivos[pid] = {
            ...docsP[0],
            contratista_nombre: `${vivas.length} contratistas`,
            sst_gate: { estado: ag.estado, observacion: ag.detalle.join(' · ') } as VerificacionSst['sst_gate'],
          }
        }
      }
      for (const [pid, v] of Object.entries(legacy)) {
        if (!efectivos[pid] && !v.migrada_a) efectivos[pid] = v
      }
      setGates(efectivos)
    } catch {
      toast('Error al cargar la bandeja', 'error')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  // ── Señales de alcance en FACTURADOS: detalle lazy + TAREA idempotente ──
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const facturadas = separarSenales(proyectos).facturadas
      const detalle: typeof senalesFact = []
      for (const p of facturadas) {
        try {
          const asigs = await cargarAsignaciones(p.id)
          for (const a of asigs) {
            if (!a.alcance_desactualizado || a.estado === 'cancelada') continue
            detalle.push({
              pid: p.id, consecutivo: p.consecutivo, asigId: a.id,
              contratista: a.contratista_nombre,
              dias: diasSenal(a.alcance_desactualizado.fecha),
              version: a.alcance_desactualizado.version,
            })
            // TAREA idempotente por id determinístico (una sola vez por señal;
            // reabrir la bandeja jamás duplica). La crea quien pueda asignar.
            if (!puedeAsignarTareasUI(user?.rol)) continue
            const tRef = doc(db, 'tareas', ID_TAREA_SENAL(p.id, a.id))
            const tSnap = await getDoc(tRef)
            if (tSnap.exists()) continue
            // Responsable: quien decide corregir cifras de proyectos cerrados
            // — gerencia_general activo; fallback admin. Jamás hardcodeado.
            const uSnap = await getDocs(query(collection(db, 'users'),
              where('rol', '==', 'gerencia_general'), where('estado', '==', 'activo')))
            const resp = uSnap.docs[0] ?? (await getDocs(query(collection(db, 'users'),
              where('rol', '==', 'admin'), where('estado', '==', 'activo')))).docs[0]
            if (!resp) continue
            const ahora = Timestamp.now()
            await setDoc(tRef, construirTareaSenal({
              proyectoId: p.id, proyectoConsecutivo: p.consecutivo, asignacionId: a.id,
              contratista: a.contratista_nombre, senalVersion: a.alcance_desactualizado.version,
              senalFecha: a.alcance_desactualizado.fecha,
              responsable: { uid: resp.id, nombre: (resp.data().nombre as string) ?? '' },
            }, { uid: user?.uid ?? '', nombre: user?.nombre ?? '' }, ahora, UMBRAL_SENAL_ALCANCE_DIAS))
          }
        } catch { /* el aviso igual lista por el contador; la tarea se reintenta al reabrir */ }
      }
      if (vivo) setSenalesFact(detalle)
    })()
    return () => { vivo = false }
  }, [proyectos]) // eslint-disable-line react-hooks/exhaustive-deps

  // 'todas' = el ciclo activo (los cerrados solo en su sección/histórico).
  // "Por cobrar" usa PREDICADO, no estado: incluye el liquidado ANTICIPADO
  // cuyo pago sigue pendiente (23-jul). P2-2: "Por aprobar"/"Por girar"
  // suman las asignaciones de los proyectos MIGRADOS (contadas del resumen
  // denormalizado) a la vía de estado legacy. Extraído del memo (19-oct)
  // para que el filtro por cliente derive sus conteos de la MISMA sección.
  const estadoSeccion = SECCIONES_ADMINISTRATIVA.find(s => s.clave === seccion)?.estado
  const enSeccion = (p: Proyecto) =>
    seccion === 'por_cobrar' ? pagoClientePendiente(p)
    : seccion === 'por_aprobar' ? (p.estado === 'preliquidacion_definida' || asignacionesPorAprobar(p) > 0)
    : seccion === 'por_anticipo' ? (p.estado === 'preliquidacion_aprobada' || asignacionesPorGirar(p) > 0)
    : seccion === 'en_camino' ? enCaminoAdministrativa(p.estado)
    : estadoSeccion ? p.estado === estadoSeccion
    : (p.estado !== 'cerrado' && p.estado !== 'cancelado')

  // 19-oct: filtro por CLIENTE — desplegable con conteo (patrón Obras y
  // Verificaciones, no chips), derivado de los proyectos de la sección
  // visible (jamás de la colección `clientes`); compone en AND con la
  // búsqueda y el orden.
  const [filtroCliente, setFiltroCliente] = useState('')
  // Al cambiar de sección el filtro se limpia: las opciones son de la sección
  // visible y un cliente arrastrado podría dejar una lista vacía sin decir
  // por qué.
  useEffect(() => { setFiltroCliente('') }, [seccion])
  const clienteDe = (p: Proyecto) => (p.snapshot.cliente ?? '').trim() || '—'
  const clientesConConteo = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of proyectos.filter(enSeccion)) m.set(clienteDe(p), (m.get(clienteDe(p)) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es', { sensitivity: 'base' }))
  }, [proyectos, seccion]) // eslint-disable-line react-hooks/exhaustive-deps

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    const base = proyectos.filter(enSeccion)
      .filter(p => !filtroCliente || clienteDe(p) === filtroCliente)
    const lista = q
      ? base.filter(p =>
          p.consecutivo.toLowerCase().includes(q) ||
          p.snapshot.cliente.toLowerCase().includes(q) ||
          (p.snapshot.nombre_sitio ?? '').toLowerCase().includes(q) ||
          (p.snapshot.codigo_sitio_cliente ?? '').toLowerCase().includes(q) ||
          p.snapshot.asunto.toLowerCase().includes(q) ||
          facturasDe(p).some(f => (f.numero ?? '').toLowerCase().includes(q)))
      : base
    // Orden elegido por el usuario (27-jul): fecha con fallback a creación;
    // cliente insensible a mayúsculas/tildes con desempate por reciente.
    const millis = (p: Proyecto) => (p.fecha_actualizacion ?? p.fecha_creacion).toMillis()
    const porOrden = (a: Proyecto, b: Proyecto) =>
      orden === 'cliente'
        ? (a.snapshot.cliente.localeCompare(b.snapshot.cliente, 'es', { sensitivity: 'base' }) || millis(b) - millis(a))
        : orden === 'antiguo' ? millis(a) - millis(b) : millis(b) - millis(a)
    // En vistas multi-etapa (todas / en_camino) el agrupado por etapa se mantiene
    // como criterio primario; en una sección concreta el orden va directo.
    const multiEtapa = seccion === 'todas' || seccion === 'en_camino'
    return [...lista].sort((a, b) =>
      (multiEtapa ? idxRiel(a.estado) - idxRiel(b.estado) : 0) || porOrden(a, b))
  }, [proyectos, busqueda, seccion, orden, filtroCliente]) // eslint-disable-line react-hooks/exhaustive-deps

  const conteo = useMemo(() => Object.fromEntries(
    SECCIONES_ADMINISTRATIVA.map(s => [s.clave, proyectos.filter(p =>
      s.clave === 'por_cobrar' ? pagoClientePendiente(p)
      : s.clave === 'por_aprobar' ? (p.estado === s.estado || asignacionesPorAprobar(p) > 0)
      : s.clave === 'por_anticipo' ? (p.estado === s.estado || asignacionesPorGirar(p) > 0)
      : p.estado === s.estado).length]),
  ) as Record<string, number>, [proyectos])
  const enCamino = useMemo(() => proyectos.filter(p => enCaminoAdministrativa(p.estado)).length, [proyectos])

  // Corte de obra (07-nov): el corte emitido SUSTENTA la factura parcial —
  // el registro lo referencia y prellena el valor con lo que FALTA del corte.
  // 08-nov: solo cortes FACTURABLES (un informativo no sustenta factura); la
  // aritmética facturado vs. falta POR CORTE va a la vista, y superar el
  // facturable ADVIERTE con constancia, no bloquea (patrón sobre-giro).
  const [cortesTarget, setCortesTarget] = useState<{ id: string; consecutivo: string; numero_corte: number; total: number; facturado: number }[]>([])
  const [corteSel, setCorteSel] = useState('')

  const abrirRegistro = (p: Proyecto) => {
    setTarget(p)
    setNumero('')
    setFecha(new Date().toISOString().slice(0, 10))
    // Parcial (07-nov): prellenado con el RESTANTE por facturar (editable) —
    // con la Σ ya facturada a la vista en el modal.
    setValor(Math.max(0, p.snapshot.valor_venta - totalFacturadoDe(p)) || p.snapshot.valor_venta)
    setCufe('')
    setAdjunto(null)
    setCorteSel(''); setCortesTarget([])
    // cortes FACTURABLES emitidos, con su Σ ya facturada (varias facturas
    // pueden cubrir un corte — la cuenta queda a la vista; best-effort)
    ;(async () => {
      try {
        const snap = await getDocs(query(collection(db, 'proyectos', p.id, 'cortes'), orderBy('numero_corte', 'asc')))
        const vivas = facturasVivasDe(p)
        setCortesTarget(snap.docs
          .filter(d => d.data().tipo !== 'informativo')
          .map(d => ({
            id: d.id,
            consecutivo: d.data().consecutivo as string,
            numero_corte: d.data().numero_corte as number,
            total: (d.data().resumen as { total: number }).total,
            facturado: vivas.filter(f => f.corte_id === d.id).reduce((s, f) => s + (f.valor || 0), 0),
          })))
      } catch { /* sin cortes el selector no sale */ }
    })()
  }

  // 08-oct — la GUARDA: facturas previas del mismo sitio+cliente, a la vista
  // ANTES de registrar (vigentes y anuladas; no bloquea — parciales y
  // agrupadas son legítimas, pero nadie factura dos veces sin ver la primera).
  const previasDelSitio = useMemo(() => target
    ? facturasPreviasDelSitio(proyectos, target.id, target.snapshot.nombre_sitio, target.snapshot.cliente)
    : [], [target, proyectos])
  const numeroAgrupada = useMemo(() => target
    ? numeroFacturaEnOtroProyecto(proyectos, target.id, numero)
    : [], [target, proyectos, numero])

  const registrar = async () => {
    if (!target || !numero.trim() || !fecha || valor === undefined || valor <= 0) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      let adjuntoData = {}
      if (adjunto) {
        const nombre = `${Date.now()}_${adjunto.name}`
        const snap = await uploadBytes(ref(storage, `proyectos/${target.id}/factura/${nombre}`), adjunto)
        adjuntoData = { adjunto_url: await getDownloadURL(snap.ref), adjunto_nombre: adjunto.name }
      }
      // Parcial (07-nov): el builder decide lista, Σ, transición y constancias
      // (completa/parcial/sobre-valor). El singular legacy se materializa como
      // facturas[0] en este mismo write (deleteField del campo viejo).
      const corte = cortesTarget.find(c => c.id === corteSel)
      const r = patchRegistrarFacturaParcial(target, {
        numero: numero.trim(),
        fecha: Timestamp.fromDate(new Date(fecha + 'T12:00:00')),
        valor,
        ...(cufe.trim() ? { cufe: cufe.trim() } : {}),
        ...(corte ? { corte_id: corte.id, corte_consecutivo: corte.consecutivo } : {}),
        ...adjuntoData,
        registrado_por: user?.uid ?? '',
        fecha_registro: ahora,
      }, user?.uid ?? '', ahora, user?.nombre, corte?.total)
      if (!r) { toast('El proyecto no está en un estado facturable', 'error'); return }
      await updateDoc(doc(db, 'proyectos', target.id), {
        ...r.padre,
        facturacion: deleteField(),
      })
      toast(r.completa
        ? (r.padre.estado === 'facturado'
            ? `Factura ${numero.trim()} registrada — facturación COMPLETA: proyecto facturado`
            : `Factura ${numero.trim()} registrada — facturación COMPLETA (el estado avanza con el handoff)`)
        : `Factura ${numero.trim()} registrada — PARCIAL: ${fmtMoney(r.total)} de ${fmtMoney(target.snapshot.valor_venta)}`)
      if (r.sobrepasa) toast('⚠ La suma facturada SUPERA el valor del proyecto — quedó constancia en el historial', 'error')
      if (r.sobrepasaCorte) toast(`⚠ La Σ facturada contra el corte (${fmtMoney(r.facturadoCorte)}) SUPERA su facturable — quedó constancia en el historial`, 'error')
      setTarget(null)
      await load()
    } catch {
      toast('Error al registrar la factura (verifica tu rol)', 'error')
    } finally { setAplicando(false) }
  }

  // ── Anular UNA factura de la lista (07-nov — marcador + nota crédito;
  //    nunca editar número ni CUFE; con pago del cliente encima se bloquea) ──
  const anularFactura = async () => {
    if (!anularTarget || anularIndice == null) return
    const r = patchAnularFacturaDeLista(anularTarget, anularIndice, anularMotivo, notaCredito, user?.uid ?? '', Timestamp.now(), user?.nombre)
    if (!r) return
    setAplicando(true)
    try {
      await updateDoc(doc(db, 'proyectos', anularTarget.id), {
        ...r.padre,
        facturacion: deleteField(),
      })
      toast(r.padre.estado
        ? 'Factura anulada — la facturación dejó de estar completa: el proyecto vuelve a Por facturar'
        : `Factura anulada — Σ facturada vigente ${fmtMoney(r.total)}`)
      setAnularTarget(null)
      setAnularIndice(null)
      setAnularMotivo('')
      setNotaCredito('')
      await load()
    } catch {
      toast('Error al anular la factura (verifica tu rol)', 'error')
    } finally { setAplicando(false) }
  }

  // ── B2 — pago del cliente (el dinero se mueve en bancos; aquí se REGISTRA) ──
  const abrirPago = (p: Proyecto) => {
    setPagoTarget(p)
    setPagoFecha(new Date().toISOString().slice(0, 10))
    setPagoValor(totalFacturadoDe(p) || p.snapshot.valor_venta)   // prellenado con la Σ facturada viva
    setPagoMedio('transferencia')
    setPagoComprobante(null)
  }

  const registrarPago = async () => {
    if (!pagoTarget || !pagoFecha || pagoValor === undefined || pagoValor <= 0) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      let comprobanteData = {}
      if (pagoComprobante) {
        const nombre = `${Date.now()}_${pagoComprobante.name}`
        const snap = await uploadBytes(ref(storage, `proyectos/${pagoTarget.id}/pago/${nombre}`), pagoComprobante)
        comprobanteData = { comprobante_url: await getDownloadURL(snap.ref), comprobante_nombre: pagoComprobante.name }
      }
      // Cobro POSTERIOR a una liquidación anticipada: llena pago_cliente SIN
      // cambiar el estado (ya avanzó a liquidado_contratista) — y con eso el
      // cierre queda desbloqueado.
      const posterior = pagoTarget.estado === 'liquidado_contratista'
      await updateDoc(doc(db, 'proyectos', pagoTarget.id), {
        pago_cliente: {
          fecha: Timestamp.fromDate(new Date(pagoFecha + 'T12:00:00')),
          valor: pagoValor,
          medio: pagoMedio,
          ...comprobanteData,
          registrado_por: user?.uid ?? '',
          fecha_registro: ahora,
        },
        ...(posterior ? {} : { estado: 'pagado_cliente' }),
        fecha_actualizacion: ahora,
        historial: arrayUnion({
          de: pagoTarget.estado, a: posterior ? pagoTarget.estado : 'pagado_cliente', por: user?.uid ?? '', ...(user?.nombre ? { por_nombre: user.nombre } : {}), fecha: ahora,
          motivo: `Pago del cliente registrado — ${fmtMoney(pagoValor)} por ${MEDIO_PAGO_LABEL[pagoMedio].toLowerCase()}` +
            (posterior ? ' (posterior a la liquidación anticipada — cierra la cuenta por cobrar; el estado se mantiene)' : ''),
        }),
      })
      toast(posterior ? 'Cobro registrado — el proyecto ya puede cerrarse' : 'Pago del cliente registrado — proyecto pagado')
      setPagoTarget(null)
      await load()
    } catch {
      toast('Error al registrar el pago (verifica tu rol)', 'error')
    } finally { setAplicando(false) }
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div>
        {/* Saludo personalizado (23-jul): primer nombre del perfil; sin
            nombre real, saludo neutro — jamás rompe. OJO: AuthContext hace
            fallback nombre=email cuando el perfil no lo trae — un '@' no es
            un nombre. */}
        <h1 className="text-2xl font-bold text-gray-800">
          {user?.nombre?.trim() && !user.nombre.includes('@')
            ? `Hola, ${user.nombre.trim().split(/\s+/)[0]} 👋`
            : 'Hola 👋'}
        </h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Aquí tienes tu ciclo completo en un solo lugar: aprobar preliquidaciones, registrar
          anticipos, recibir los soportes y dar luz verde a la facturación, registrar el cobro
          del cliente, liquidar al contratista y cerrar. La factura la haces en Siigo; el SIGP
          te va guiando etapa por etapa y deja la trazabilidad.
        </p>
      </div>

      {/* Resumen NARRATIVO: qué hay por hacer ahora y qué viene */}
      {!loading && (
        <p className="text-sm text-gray-700 bg-brand-50/60 border border-brand-100 rounded-lg px-3 py-2">
          {narrativaAdministrativa(conteo, enCamino)}
        </p>
      )}

      {/* Cola de señales (29-sep) — FACTURADOS: la referencia vive acá, pero
          EL QUE OBLIGA es la tarea (responsable + fecha). Sin acción de un
          clic: corregir una cifra registrada exige acto propio con OK. */}
      {senalesFact.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <p className="font-semibold">
            ⚠ Señales de alcance en proyectos FACTURADOS ({senalesFact.length}) — cada una tiene su
            tarea con responsable y fecha en el módulo de Tareas.
          </p>
          <ul className="mt-1 text-xs space-y-0.5">
            {senalesFact.map(s => (
              <li key={`${s.pid}_${s.asigId}`}>
                <Link to={`/sigp/proyectos/${s.pid}?senal=1`} className="underline underline-offset-2 font-mono">{s.consecutivo}</Link>
                {' '}· {s.contratista} · señal v{s.version} ·{' '}
                <span className={s.dias > UMBRAL_SENAL_ALCANCE_DIAS ? 'font-bold text-red-700' : ''}>hace {s.dias} días</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-amber-700">
            Corregir la cifra registrada de un proyecto facturado requiere decisión con OK y acto
            propio con traza — no hay acción de un clic aquí a propósito.
          </p>
        </div>
      )}

      {/* Parte B (28-oct) — SALDOS POR PAGAR: la liquidación concilió cuánto
          se debe; esto lista a quién todavía no le SALIÓ el dinero. Patrón
          "Por facturar" (#145): listar no alcanza, tiene que verse. */}
      {proyectos.some(p => (p.resumen_asignaciones?.saldos_pendientes ?? 0) > 0) && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <p className="font-semibold">
            💵 Saldos de contratista por pagar — {proyectos.filter(p => (p.resumen_asignaciones?.saldos_pendientes ?? 0) > 0).length} proyecto(s):
            el pago se registra en la ficha, tarjeta del contratista («Registrar pago del saldo»).
          </p>
          <ul className="mt-1 text-xs space-y-0.5">
            {proyectos.filter(p => (p.resumen_asignaciones?.saldos_pendientes ?? 0) > 0).map(p => (
              <li key={p.id}>
                <Link to={`/sigp/proyectos/${p.id}`} className="underline underline-offset-2 font-mono">{p.consecutivo}</Link>
                {' '}· {p.snapshot.cliente} · {p.resumen_asignaciones!.saldos_pendientes} saldo(s) pendiente(s)
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-emerald-700">
            El CIERRE del proyecto exige los saldos pagados — cerrar con un saldo sin pagar sería
            cerrar sobre una mentira.
          </p>
        </div>
      )}

      {/* Parte D (31-oct): solicitudes de anticipo adicional en evaluación —
          la cola de Marcela; se evalúan en la ficha, tarjeta del contratista. */}
      {proyectos.some(p => (p.resumen_asignaciones?.solicitudes_anticipo_pendientes ?? 0) > 0) && (
        <div className="rounded-lg border border-brand-300 bg-brand-50 px-4 py-2.5 text-sm text-brand-800">
          <p className="font-semibold">
            ✉ Solicitudes de anticipo por evaluar — {proyectos.filter(p => (p.resumen_asignaciones?.solicitudes_anticipo_pendientes ?? 0) > 0).length} proyecto(s):
            se evalúan en la ficha, tarjeta del contratista («Evaluar solicitud de anticipo») — girar con comprobante, o devolver con motivo.
          </p>
          <ul className="mt-1 text-xs space-y-0.5">
            {proyectos.filter(p => (p.resumen_asignaciones?.solicitudes_anticipo_pendientes ?? 0) > 0).map(p => (
              <li key={p.id}>
                <Link to={`/sigp/proyectos/${p.id}`} className="underline underline-offset-2 font-mono">{p.consecutivo}</Link>
                {' '}· {p.snapshot.cliente} · {p.resumen_asignaciones!.solicitudes_anticipo_pendientes} solicitud(es) en evaluación
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Las 7 secciones del ciclo, con contador. 'Todo el ciclo' = todo lo
          vivo (acción + en camino); 'En camino' = informativa. */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <button onClick={() => setSeccion('todas')}
          className={`px-3 py-1.5 rounded-full text-xs font-medium border ${seccion === 'todas' ? 'bg-brand-700 border-brand-700 text-white' : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'}`}>
          Todo el ciclo ({proyectos.filter(p => p.estado !== 'cerrado' && p.estado !== 'cancelado').length})
        </button>
        {SECCIONES_ADMINISTRATIVA.map(s => (
          <button key={s.clave} onClick={() => setSeccion(s.clave)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border ${seccion === s.clave ? 'bg-brand-700 border-brand-700 text-white' : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'} ${conteo[s.clave] === 0 ? 'opacity-60' : ''}`}>
            {s.etiqueta} ({conteo[s.clave]})
          </button>
        ))}
        <button onClick={() => setSeccion('en_camino')}
          title="Proyectos en preparación/ejecución — informativa, aún no le tocan a Gerencia Administrativa"
          className={`px-3 py-1.5 rounded-full text-xs font-medium border border-dashed ${seccion === 'en_camino' ? 'bg-gray-700 border-gray-700 text-white' : 'bg-white border-gray-400 text-gray-500 hover:bg-gray-50'} ${enCamino === 0 ? 'opacity-60' : ''}`}>
          En camino ({enCamino})
        </button>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <input value={busqueda} onChange={e => setBusqueda(e.target.value)}
          placeholder="Buscar por PRY, sitio, código, cliente o N° de factura…"
          className="flex-1 min-w-[260px] px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
        <select value={filtroCliente} onChange={e => setFiltroCliente(e.target.value)}
          title="Filtra los proyectos de la sección por cliente"
          className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-300">
          <option value="">Todos los clientes</option>
          {clientesConConteo.map(([c, n]) => (
            <option key={c} value={c}>{c} ({n})</option>
          ))}
        </select>
        <select value={orden} onChange={e => cambiarOrden(e.target.value as OrdenBandeja)}
          title="Orden de los proyectos dentro de la sección"
          className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-300">
          <option value="reciente">Más reciente</option>
          <option value="antiguo">Más antiguo</option>
          <option value="cliente">Cliente (A–Z)</option>
        </select>
      </div>

      <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
              <th className="py-3 px-4 font-semibold">Proyecto</th>
              <th className="py-3 px-4 font-semibold">Sitio</th>
              <th className="py-3 px-4 font-semibold">Cliente</th>
              <th className="py-3 px-4 font-semibold text-right">Valor pactado</th>
              <th className="py-3 px-4 font-semibold">Factura</th>
              <th className="py-3 px-4 font-semibold">Pago</th>
              <th className="py-3 px-4 font-semibold">Estado</th>
              <th className="py-3 px-4 font-semibold text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={8} className="py-10 text-center text-gray-400">Cargando…</td></tr>
            )}
            {!loading && filtrados.length === 0 && (
              <tr><td colSpan={8} className="py-12 text-center text-gray-400">
                No hay proyectos en el ciclo de facturación{busqueda || filtroCliente ? ' con ese filtro o búsqueda' : ''}.
              </td></tr>
            )}
            {!loading && filtrados.map(p => (
              <tr key={p.id} className="border-b border-gray-100 hover:bg-gray-50">
                <td className="py-3 px-4">
                  <Link to={`/sigp/proyectos/${p.id}`} className="font-mono text-brand-700 font-semibold hover:underline">
                    {p.consecutivo}
                  </Link>
                </td>
                <td className="py-3 px-4">
                  <span className="font-medium text-gray-800">{p.snapshot.nombre_sitio || p.snapshot.asunto}</span>
                  {p.snapshot.codigo_sitio_cliente && p.snapshot.codigo_sitio_cliente !== 'N/A' && (
                    <span className="ml-1.5 text-[11px] font-mono text-gray-400">{p.snapshot.codigo_sitio_cliente}</span>
                  )}
                </td>
                <td className="py-3 px-4 text-gray-700">{p.snapshot.cliente}</td>
                <td className="py-3 px-4 text-right font-mono text-gray-700">{fmtMoney(p.snapshot.valor_venta)}</td>
                <td className="py-3 px-4">
                  {/* Parcial (07-nov): la Σ facturada contra el valor, SIEMPRE
                      a la vista — un proyecto parcial no está facturado ni sin
                      facturar, y la columna lo dice. */}
                  {(() => {
                    const vivas = facturasVivasDe(p)
                    if (vivas.length === 0) return <span className="text-gray-300 text-xs">—</span>
                    const total = totalFacturadoDe(p)
                    const completa = facturacionCompletaDe(p)
                    return (
                      <div className="text-xs text-gray-700 space-y-0.5">
                        {vivas.map((f, i) => (
                          <div key={i}>
                            <span className="font-mono font-semibold">{f.numero}</span>
                            <span className="text-gray-400"> · {fFecha(f.fecha)} · {fmtMoney(f.valor)}</span>
                            {f.corte_consecutivo && <span className="ml-1 text-[10px] font-mono text-gray-400">({f.corte_consecutivo})</span>}
                            {f.adjunto_url && (
                              <a href={f.adjunto_url} target="_blank" rel="noreferrer"
                                className="ml-1.5 text-brand-700 underline underline-offset-2">PDF</a>
                            )}
                          </div>
                        ))}
                        <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          total > p.snapshot.valor_venta ? 'bg-red-100 text-red-800'
                          : completa ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                          Σ {fmtMoney(total)} de {fmtMoney(p.snapshot.valor_venta)}
                          {total > p.snapshot.valor_venta ? ' ⚠ SUPERA el valor' : completa ? ' · completa' : ` · ${Math.round(total / Math.max(1, p.snapshot.valor_venta) * 100)}%`}
                        </span>
                      </div>
                    )
                  })()}
                </td>
                <td className="py-3 px-4">
                  {p.pago_cliente ? (
                    <span className="text-xs text-gray-700">
                      <span className="font-mono">{fmtMoney(p.pago_cliente.valor)}</span>
                      <span className="text-gray-400"> · {MEDIO_PAGO_LABEL[p.pago_cliente.medio]} · {fFecha(p.pago_cliente.fecha)}</span>
                      {p.pago_cliente.comprobante_url && (
                        <a href={p.pago_cliente.comprobante_url} target="_blank" rel="noreferrer"
                          className="ml-1.5 text-brand-700 underline underline-offset-2">PDF</a>
                      )}
                    </span>
                  ) : <span className="text-gray-300 text-xs">—</span>}
                </td>
                <td className="py-3 px-4">
                  <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${ESTADO_PRY_COLOR[p.estado]}`}>
                    {ESTADO_PRY_LABEL[p.estado]}
                  </span>
                  {/* P2-2: por qué un migrado aparece en Por aprobar/Por girar */}
                  {(asignacionesPorAprobar(p) > 0 || asignacionesPorGirar(p) > 0) && (
                    <span className="block mt-0.5 text-[11px] text-amber-700">
                      {asignacionesPorAprobar(p) > 0 && `${asignacionesPorAprobar(p)} asignación(es) por aprobar`}
                      {asignacionesPorAprobar(p) > 0 && asignacionesPorGirar(p) > 0 && ' · '}
                      {asignacionesPorGirar(p) > 0 && `${asignacionesPorGirar(p)} por girar anticipo`}
                    </span>
                  )}
                  {/* Bloque 3a: estado del gate SST — SOLO LECTURA para gerencia,
                      leído de la proyección verificaciones_sst (el gate lo marca
                      SST en /verificacion-contratistas); sin 'al_dia' la
                      liquidación queda bloqueada (Bloque 3b). */}
                  {/* 08-oct — ANTIGÜEDAD en Por facturar: un proyecto de julio
                      esperando factura en octubre no es un pendiente, es una
                      SEÑAL (la capa 1 del caso FV 1807-1809: el panel sirvió
                      la trampa ofreciéndolos meses como pendientes). */}
                  {p.estado === 'enviado_a_facturacion' && (() => {
                    const d = diasEnPorFacturar(p)
                    return d != null && d >= 1 && (
                      <span className={`block w-fit mt-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        d > UMBRAL_POR_FACTURAR_DIAS ? 'bg-red-100 text-red-800' : 'bg-gray-100 text-gray-600'}`}
                        title={d > UMBRAL_POR_FACTURAR_DIAS
                          ? `Lleva ${d} días esperando factura — más de un ciclo de facturación: puede estar facturado POR FUERA del panel (verifica antes de facturar)`
                          : 'Días desde el handoff a facturación'}>
                        en Por facturar hace {d} día{d === 1 ? '' : 's'}
                      </span>
                    )
                  })()}
                  {(p.facturas_anuladas?.length ?? 0) > 0 && (
                    <span className="block w-fit mt-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700"
                      title={p.facturas_anuladas!.map(f => `${f.numero} (NC ${f.nota_credito})`).join(' · ')}>
                      🧾 {p.facturas_anuladas!.length} factura(s) anulada(s)
                    </span>
                  )}
                  {enColaVerificacionSst(p.estado) && (
                    <span
                      className={`block w-fit mt-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${SST_GATE_COLOR[estadoSstGate(gates[p.id] ?? {})]}`}
                      title={esAvalFisico(gates[p.id]?.sst_gate)
                        ? `Gate SST — aval por FORMATOS FÍSICOS (${LEYENDA_AVAL_FISICO}). ${resumenCustodiaFisica(gates[p.id].sst_gate!.fisico!)}`
                        : gates[p.id]?.sst_gate?.observacion
                          ? `Gate SST — observación: ${gates[p.id].sst_gate!.observacion}`
                          : 'Gate SST: verificación del contratista, previa a la liquidación'}>
                      {SST_GATE_LABEL[estadoSstGate(gates[p.id] ?? {})]}
                      {esAvalFisico(gates[p.id]?.sst_gate) && ' · 📄 físico'}
                    </span>
                  )}
                </td>
                <td className="py-3 px-4 text-right">
                  {/* Facturación PARCIAL (07-nov, caso SENA): registrable desde
                      en_ejecucion — se factura por avance, no al final. En los
                      estados pre-handoff es un botón ADICIONAL (no reemplaza la
                      acción del riel); anular es por factura y vive aquí mismo
                      mientras no haya pago del cliente. */}
                  {puedeRegistrar && ESTADOS_REGISTRO_FACTURA.includes(p.estado) && p.estado !== 'enviado_a_facturacion' && p.estado !== 'facturado' && (
                    <div className="mb-1.5 flex items-center justify-end gap-2">
                      <button onClick={() => abrirRegistro(p)}
                        title="Factura parcial por avance — la Σ facturada contra el valor del proyecto queda a la vista"
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-brand-300 text-brand-700 hover:bg-brand-50">
                        🧾 Factura parcial
                      </button>
                      {facturasVivasDe(p).length > 0 && !p.pago_cliente && (
                        <button onClick={() => { setAnularTarget(p); setAnularIndice(null); setAnularMotivo(''); setNotaCredito('') }}
                          className="text-xs px-2.5 py-1.5 rounded-lg font-medium border border-rose-300 text-rose-700 hover:bg-rose-50">
                          Anular
                        </button>
                      )}
                    </div>
                  )}
                  {/* Las acciones de preliquidación YA existen en la ficha del
                      proyecto (F2.1.c) — aquí se SURFACEAN con enlace directo,
                      no se reinventan. */}
                  {(p.estado === 'preliquidacion_definida' || p.estado === 'preliquidacion_aprobada'
                    || asignacionesPorAprobar(p) > 0 || asignacionesPorGirar(p) > 0) && puedeAprobarPreliquidacionUI(user?.rol) ? (
                    // P2-2: en migrados la acción vive POR ASIGNACIÓN en la ficha
                    // (surfacear, no reinventar — mismo patrón de siempre)
                    <Link to={`/sigp/proyectos/${p.id}`}
                      className="inline-block text-xs px-3 py-1.5 rounded-lg font-medium border border-brand-300 text-brand-700 hover:bg-brand-50">
                      {asignacionesPorAprobar(p) > 0
                        ? `✓ Aprobar preliquidación (${asignacionesPorAprobar(p)} asig.) →`
                        : asignacionesPorGirar(p) > 0
                          ? `💸 Registrar anticipo (${asignacionesPorGirar(p)} asig.) →`
                          : p.estado === 'preliquidacion_definida' ? '✓ Aprobar preliquidación →' : '💸 Registrar anticipo →'}
                    </Link>
                  ) : p.estado === 'enviado_a_facturacion' && puedeRegistrar ? (
                    <div className="flex items-center justify-end gap-2">
                      <button onClick={() => abrirRegistro(p)}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-brand-300 text-brand-700 hover:bg-brand-50">
                        🧾 Registrar factura
                      </button>
                      {facturasVivasDe(p).length > 0 && !p.pago_cliente && (
                        <button onClick={() => { setAnularTarget(p); setAnularIndice(null); setAnularMotivo(''); setNotaCredito('') }}
                          className="text-xs px-2.5 py-1.5 rounded-lg font-medium border border-rose-300 text-rose-700 hover:bg-rose-50">
                          Anular
                        </button>
                      )}
                    </div>
                  ) : p.estado === 'facturado' && puedeRegistrar ? (
                    <div className="flex items-center justify-end gap-2">
                      <button onClick={() => abrirPago(p)}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-emerald-300 text-emerald-700 hover:bg-emerald-50">
                        💰 Registrar pago del cliente
                      </button>
                      {/* 08-oct — anular y reemplazar, nunca editar: número y
                          CUFE no se tocan; con pago encima se bloquea. */}
                      {!p.pago_cliente && (
                        <button onClick={() => { setAnularTarget(p); setAnularIndice(null); setAnularMotivo(''); setNotaCredito('') }}
                          title="Anula UNA factura de la lista con motivo y nota crédito; queda congelada fuera de la suma (CUFE intacto) y la correcta se registra como factura nueva"
                          className="text-xs px-3 py-1.5 rounded-lg font-medium border border-rose-300 text-rose-700 hover:bg-rose-50">
                          Anular factura
                        </button>
                      )}
                      {/* Anticipada (23-jul): pagar al contratista ANTES de
                          cobrar, por acuerdo — gate SST innegociable.
                          17-sep: en migrados la liquidación vive POR ASIGNACIÓN
                          en la ficha (el modal del padre leía campos borrados
                          por la migración y conciliaba en $0). */}
                      {puedeLiquidar && (p.resumen_asignaciones ? (
                        <Link to={`/sigp/proyectos/${p.id}`}
                          title="En este proyecto la liquidación es por asignación — se hace desde la ficha (anticipada: requiere acuerdo con Gerencia de Proyectos; gate SST innegociable)"
                          className="inline-block text-xs px-3 py-1.5 rounded-lg font-medium border border-amber-300 text-amber-700 hover:bg-amber-50">
                          {asignacionesPorLiquidar(p) > 0
                            ? `⏩ Liquidar anticipado (${asignacionesPorLiquidar(p)} asig.) →`
                            : '⏩ Liquidar anticipado →'}
                        </Link>
                      ) : (
                        <button onClick={() => setLiquidacionTarget(p)}
                          disabled={!sstGateAlDia(gates[p.id] ?? {})}
                          title={sstGateAlDia(gates[p.id] ?? {})
                            ? 'Liquidar al contratista ANTES del pago del cliente (requiere acuerdo con Gerencia de Proyectos)'
                            : 'Bloqueada: falta el aval de SST (gate al día)'}
                          className="text-xs px-3 py-1.5 rounded-lg font-medium border border-amber-300 text-amber-700 hover:bg-amber-50 disabled:opacity-40 disabled:cursor-not-allowed">
                          ⏩ Liquidar anticipado
                        </button>
                      ))}
                    </div>
                  ) : p.estado === 'pagado_cliente' && puedeLiquidar ? (
                    // 3b — liquidar exige el gate SST al día (la regla también).
                    // 17-sep: en migrados la acción vive POR ASIGNACIÓN en la
                    // ficha (surfacear, no reinventar — patrón aprobar/girar);
                    // el modal del padre queda solo-legacy.
                    p.resumen_asignaciones ? (
                      <Link to={`/sigp/proyectos/${p.id}`}
                        title="En este proyecto la liquidación es por asignación — se hace desde la ficha (el gate SST se exige allá y en la regla)"
                        className="inline-block text-xs px-3 py-1.5 rounded-lg font-medium border border-brand-300 text-brand-700 hover:bg-brand-50">
                        {asignacionesPorLiquidar(p) > 0
                          ? `🧮 Liquidar asignaciones (${asignacionesPorLiquidar(p)}) →`
                          : '🧮 Liquidar asignaciones →'}
                      </Link>
                    ) : (
                      <button onClick={() => setLiquidacionTarget(p)}
                        disabled={!sstGateAlDia(gates[p.id] ?? {})}
                        title={sstGateAlDia(gates[p.id] ?? {}) ? undefined : 'Bloqueada: falta el aval de SST (gate al día)'}
                        className="text-xs px-3 py-1.5 rounded-lg font-medium border border-brand-300 text-brand-700 hover:bg-brand-50 disabled:opacity-40 disabled:cursor-not-allowed">
                        🧮 Liquidar contratista
                      </button>
                    )
                  ) : p.estado === 'liquidado_contratista' || p.estado === 'cerrado' ? (
                    <div className="flex items-center justify-end gap-2">
                      {p.liquidacion && (
                        <button onClick={() => descargarPdfLiquidacion(p)} disabled={aplicando}
                          className="text-xs px-3 py-1.5 rounded-lg font-medium border border-gray-300 text-gray-700 hover:bg-gray-50">
                          📄 Liquidación
                        </button>
                      )}
                      {/* 17-sep: liquidado POR ASIGNACIÓN — los PDFs viven en
                          la ficha, uno por contratista */}
                      {!p.liquidacion && p.resumen_asignaciones && (
                        <Link to={`/sigp/proyectos/${p.id}`}
                          className="inline-block text-xs px-3 py-1.5 rounded-lg font-medium border border-gray-300 text-gray-700 hover:bg-gray-50">
                          📄 Liquidaciones (en la ficha) →
                        </Link>
                      )}
                      {/* Anticipada: el cobro pendiente se registra DESPUÉS
                          (llena pago_cliente sin cambiar el estado) */}
                      {p.estado === 'liquidado_contratista' && !p.pago_cliente && puedeRegistrar && (
                        <button onClick={() => abrirPago(p)}
                          className="text-xs px-3 py-1.5 rounded-lg font-medium border border-emerald-300 text-emerald-700 hover:bg-emerald-50">
                          💰 Registrar cobro pendiente
                        </button>
                      )}
                      {/* Bloque final: cerrar solo desde liquidado CON el pago
                          registrado (no se cierra con cuenta por cobrar
                          abierta); un cerrado es SOLO LECTURA */}
                      {p.estado === 'liquidado_contratista' && puedeCerrar && (
                        <button onClick={() => { setCierreTarget(p); setNotasCierre('') }}
                          disabled={!puedeCerrarseProyecto(p)}
                          title={razonCierreBloqueado(p) ? `Bloqueado: ${razonCierreBloqueado(p)}` : undefined}
                          className="text-xs px-3 py-1.5 rounded-lg font-medium border border-brand-300 text-brand-700 hover:bg-brand-50 disabled:opacity-40 disabled:cursor-not-allowed">
                          🏁 Cerrar proyecto
                        </button>
                      )}
                    </div>
                  ) : enCaminoAdministrativa(p.estado) ? (
                    // Mapa proactivo: etapa clara de lo que AÚN no le toca
                    <span className="text-[11px] text-gray-500 italic">
                      {ETIQUETA_EN_CAMINO[p.estado as keyof typeof ETIQUETA_EN_CAMINO]}
                    </span>
                  ) : (
                    // cerrado/liquidado ya salieron en la rama anterior — esto
                    // es el resto del ciclo visto por roles de solo lectura
                    <span className="text-[11px] text-gray-400">Pendiente de Gerencia Adm.</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Modal de registro — la factura se REGISTRA (emitida en el sistema externo) */}
      <Modal
        isOpen={target !== null}
        title={`Registrar factura — ${target?.consecutivo ?? ''}`}
        onClose={() => setTarget(null)}
        actions={[
          { label: 'Cancelar', onClick: () => setTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Registrando…' : 'Registrar factura',
            onClick: registrar, variant: 'primary', loading: aplicando,
          },
        ]}
      >
        <div className="space-y-3">
          <p className="text-xs text-gray-500">
            {target?.snapshot.nombre_sitio || target?.snapshot.asunto} · {target?.snapshot.cliente} ·
            pactado <span className="font-mono">{fmtMoney(target?.snapshot.valor_venta ?? 0)}</span>
          </p>
          {/* 08-oct — LA GUARDA: nadie factura dos veces sin haber visto la
              primera. No bloquea (parciales/agrupadas son legítimas), pero
              queda a la vista y en el historial. */}
          {previasDelSitio.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-1">
              <p className="font-semibold">⚠ Este sitio YA tiene factura registrada:</p>
              {previasDelSitio.map((f, i) => (
                <p key={i} className="font-mono">
                  {f.numero} · {fFecha(f.fecha)} · {fmtMoney(f.valor)} · {f.consecutivo}
                  {f.vigente ? '' : ' · ANULADA'}
                </p>
              ))}
              <p className="text-[11px] font-normal">
                Puede ser facturación parcial legítima — pero si es el mismo trabajo, NO registres otra:
                verifica primero contra el sistema contable. Si registras, el historial dejará constancia
                de que lo hiciste con esta advertencia a la vista.
              </p>
            </div>
          )}
          {numeroAgrupada.length > 0 && (
            <p className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded px-2 py-1.5">
              ℹ El número <span className="font-mono">{numero.trim()}</span> ya está registrado en{' '}
              {numeroAgrupada.join(', ')} — ¿factura AGRUPADA que cubre varios proyectos? Confirma que es la misma.
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs text-gray-500">
              Número de factura <span className="text-red-500">*</span>
              <input value={numero} onChange={e => setNumero(e.target.value)} placeholder="Ej: FE-1042"
                className="mt-1 w-full text-sm px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
            <label className="text-xs text-gray-500">
              Fecha de emisión <span className="text-red-500">*</span>
              <input type="date" value={fecha} onChange={e => setFecha(e.target.value)}
                className="mt-1 w-full text-sm px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
          </div>
          {cortesTarget.length > 0 && (
            <label className="block text-xs text-gray-500">
              Corte de obra que la sustenta <span className="text-gray-400">(opcional — prellena el valor con lo que FALTA del corte; solo cortes facturables)</span>
              <select value={corteSel}
                onChange={e => {
                  setCorteSel(e.target.value)
                  const c = cortesTarget.find(x => x.id === e.target.value)
                  if (c) setValor(Math.max(0, c.total - c.facturado) || c.total)
                }}
                className="mt-1 w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-300">
                <option value="">— Sin corte —</option>
                {cortesTarget.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.consecutivo} · corte {c.numero_corte} · facturable {fmtMoney(c.total)}
                    {c.facturado > 0 ? ` · facturado ${fmtMoney(c.facturado)} · falta ${fmtMoney(Math.max(0, c.total - c.facturado))}` : ''}
                  </option>
                ))}
              </select>
              {/* Aritmética POR CORTE en vivo: dónde queda la Σ del corte con
                  ESTE valor — superar advierte (la constancia va al historial
                  al registrar), jamás bloquea. */}
              {(() => {
                const c = cortesTarget.find(x => x.id === corteSel)
                if (!c) return null
                const nuevaSumaCorte = c.facturado + (valor ?? 0)
                return (
                  <p className={`mt-1 text-[11px] ${nuevaSumaCorte > c.total ? 'text-red-700 font-semibold' : 'text-gray-500'}`}>
                    Contra {c.consecutivo}: ya facturado {fmtMoney(c.facturado)} + esta factura = {fmtMoney(nuevaSumaCorte)} de {fmtMoney(c.total)}
                    {nuevaSumaCorte > c.total
                      ? ' — ⚠ SUPERA el facturable del corte: se registrará con constancia en el historial'
                      : nuevaSumaCorte === c.total ? ' — el corte queda facturado completo' : ` — faltará ${fmtMoney(c.total - nuevaSumaCorte)}`}
                  </p>
                )
              })()}
            </label>
          )}
          <label className="block text-xs text-gray-500">
            Valor facturado <span className="text-red-500">*</span>
            <InputExpresion valor={valor} onValor={setValor} enPesos
              className="mt-1 w-full text-sm px-3 py-2 border border-gray-300 rounded-lg text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
          </label>
          {/* Parcial (07-nov): la cuenta del proyecto SIEMPRE a la vista —
              Σ ya facturada, esta factura, y dónde queda la suma. Superar el
              valor ADVIERTE con constancia, no bloquea (patrón sobre-giro). */}
          {target && (() => {
            const yaFacturado = totalFacturadoDe(target)
            const vivas = facturasVivasDe(target)
            const nuevaSuma = yaFacturado + (valor ?? 0)
            const valorProyecto = target.snapshot.valor_venta
            return (
              <div className={`rounded-lg border px-3 py-2 text-xs space-y-1 ${
                nuevaSuma > valorProyecto ? 'border-red-300 bg-red-50 text-red-900' : 'border-gray-200 bg-gray-50 text-gray-700'}`}>
                {vivas.length > 0 && (
                  <p>Ya facturado en este proyecto: <span className="font-mono font-semibold">{fmtMoney(yaFacturado)}</span> ({vivas.map(f => f.numero).join(', ')})</p>
                )}
                <p>
                  Con esta factura: <span className="font-mono font-semibold">{fmtMoney(nuevaSuma)}</span> de{' '}
                  <span className="font-mono">{fmtMoney(valorProyecto)}</span>
                  {' '}({Math.round(nuevaSuma / Math.max(1, valorProyecto) * 100)}%)
                  {nuevaSuma >= valorProyecto && nuevaSuma <= valorProyecto && ' — facturación COMPLETA'}
                </p>
                {nuevaSuma > valorProyecto && (
                  <p className="font-semibold">⚠ La suma SUPERARÍA el valor del proyecto por {fmtMoney(nuevaSuma - valorProyecto)} — puede haber razón (adicional en camino), pero quedará constancia en el historial de que registraste con las dos cifras a la vista.</p>
                )}
                {nuevaSuma < valorProyecto && (
                  <p className="text-gray-500">Facturación PARCIAL — restarán {fmtMoney(valorProyecto - nuevaSuma)} por facturar.</p>
                )}
              </div>
            )
          })()}
          <label className="block text-xs text-gray-500">
            CUFE (factura electrónica — opcional)
            <input value={cufe} onChange={e => setCufe(e.target.value)} placeholder="Código único de factura electrónica"
              className="mt-1 w-full text-sm px-3 py-2 border border-gray-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
          </label>
          {/* 08-oct — formato del CUFE: el registro es el ÚNICO punto donde un
              error de este campo es detectable (después no se edita jamás).
              Advertencia, no bloqueo — por si hay variantes. */}
          {avisoFormatoCufe(cufe) && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
              ⚠ {avisoFormatoCufe(cufe)}
            </p>
          )}
          <label className="block text-xs text-gray-500">
            PDF de la factura (opcional)
            <input type="file" accept="application/pdf" onChange={e => setAdjunto(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-sm text-gray-600 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-brand-50 file:text-brand-700 file:text-sm file:font-medium hover:file:bg-brand-100" />
          </label>
        </div>
      </Modal>

      {/* ── 08-oct — Modal de ANULACIÓN: anular y reemplazar, nunca editar ── */}
      <Modal
        isOpen={anularTarget !== null}
        title={`Anular factura — ${anularTarget?.consecutivo ?? ''}`}
        onClose={() => setAnularTarget(null)}
        actions={[
          { label: 'Volver', onClick: () => setAnularTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Anulando…' : 'Anular la factura elegida',
            onClick: anularFactura, variant: 'danger', loading: aplicando,
            disabled: !anularTarget || anularIndice == null
              || patchAnularFacturaDeLista(anularTarget, anularIndice, anularMotivo, notaCredito, user?.uid ?? '', Timestamp.now()) === null,
          },
        ]}
      >
        {anularTarget && (
          <div className="space-y-3">
            {/* 07-nov — la anulación es POR FACTURA: se ELIGE cuál de la
                lista (con una sola, igual se elige — nada implícito). */}
            <p className="text-xs font-semibold text-gray-700">¿Cuál factura se anula?</p>
            <div className="space-y-1.5">
              {facturasDe(anularTarget).map((f, i) => f.anulada ? null : (
                <label key={i} className="flex items-start gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700 cursor-pointer">
                  <input type="radio" name="anular-factura" className="mt-0.5 accent-rose-600"
                    checked={anularIndice === i} onChange={() => setAnularIndice(i)} />
                  <span>
                    <b>N° {f.numero}</b> · {fFecha(f.fecha)} · <span className="font-mono">{fmtMoney(f.valor)}</span>
                    {f.corte_consecutivo && <span className="ml-1 font-mono text-[10px] text-gray-400">({f.corte_consecutivo})</span>}
                    {f.cufe && <span className="block font-mono text-[10px] break-all text-gray-500">CUFE {f.cufe}</span>}
                  </span>
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-600">
              El registro NO desaparece: queda en la lista <b>fuera de la suma</b>, con su número y su
              CUFE intactos — es un hecho fiscal que ocurrió. Si la facturación deja de estar completa,
              el proyecto vuelve a <b>Por facturar</b>; la correcta se registra como <b>registro nuevo</b>.
              El número y el CUFE no se editan en ningún camino: un documento fiscal no se corrige, se reemplaza.
            </p>
            <label className="block text-xs text-gray-500">
              N° de la nota crédito (DIAN) <span className="text-red-500">*</span>
              <input value={notaCredito} onChange={e => setNotaCredito(e.target.value)} placeholder="Ej: NC-204"
                className="mt-1 w-full text-sm px-3 py-2 border border-gray-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-rose-300" />
            </label>
            <label className="block text-xs text-gray-500">
              Motivo <span className="text-red-500">*</span>
              <textarea value={anularMotivo} onChange={e => setAnularMotivo(e.target.value)} rows={2} autoFocus
                placeholder="Por qué se anula esta factura…"
                className="mt-1 w-full text-sm px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-300" />
            </label>
          </div>
        )}
      </Modal>

      {/* B2 — Modal de pago del cliente (se REGISTRA; el dinero se mueve en bancos) */}
      <Modal
        isOpen={pagoTarget !== null}
        title={`Registrar pago del cliente — ${pagoTarget?.consecutivo ?? ''}`}
        onClose={() => setPagoTarget(null)}
        actions={[
          { label: 'Cancelar', onClick: () => setPagoTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Registrando…' : 'Registrar y marcar pagado',
            onClick: registrarPago, variant: 'primary', loading: aplicando,
          },
        ]}
      >
        <div className="space-y-3">
          <p className="text-xs text-gray-500">
            {pagoTarget?.snapshot.nombre_sitio || pagoTarget?.snapshot.asunto} · {pagoTarget?.snapshot.cliente} ·
            facturado <span className="font-mono">{fmtMoney(pagoTarget ? totalFacturadoDe(pagoTarget) : 0)}</span>
            {pagoTarget && facturasVivasDe(pagoTarget).length > 0 && (
              <span className="font-mono"> ({facturasVivasDe(pagoTarget).map(f => f.numero).join(', ')})</span>
            )}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs text-gray-500">
              Fecha del pago <span className="text-red-500">*</span>
              <input type="date" value={pagoFecha} onChange={e => setPagoFecha(e.target.value)}
                className="mt-1 w-full text-sm px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
            <label className="text-xs text-gray-500">
              Medio de pago <span className="text-red-500">*</span>
              <select value={pagoMedio} onChange={e => setPagoMedio(e.target.value as MedioPago)}
                className="mt-1 w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-300">
                {MEDIOS_PAGO.map(m => <option key={m} value={m}>{MEDIO_PAGO_LABEL[m]}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-xs text-gray-500">
            Valor recibido <span className="text-red-500">*</span>
            <InputExpresion valor={pagoValor} onValor={setPagoValor} enPesos
              className="mt-1 w-full text-sm px-3 py-2 border border-gray-300 rounded-lg text-right font-mono focus:outline-none focus:ring-2 focus:ring-brand-300" />
          </label>
          {pagoValor !== undefined && pagoTarget && totalFacturadoDe(pagoTarget) > 0 && pagoValor !== totalFacturadoDe(pagoTarget) && (
            <p className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1.5">
              ⚠ El valor recibido difiere de la Σ facturada ({fmtMoney(totalFacturadoDe(pagoTarget))}) — verifica antes de
              registrar. (Pagos parciales/abonos: extensión futura si el área los confirma.)
            </p>
          )}
          <label className="block text-xs text-gray-500">
            Comprobante del pago (opcional)
            <input type="file" accept="application/pdf" onChange={e => setPagoComprobante(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-sm text-gray-600 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-brand-50 file:text-brand-700 file:text-sm file:font-medium hover:file:bg-brand-100" />
          </label>
        </div>
      </Modal>

      {/* Bloque final — cierre del proyecto con resumen de completitud */}
      <Modal
        isOpen={cierreTarget !== null}
        title={`Cerrar proyecto — ${cierreTarget?.consecutivo ?? ''}`}
        onClose={() => setCierreTarget(null)}
        actions={[
          { label: 'Volver', onClick: () => setCierreTarget(null), variant: 'secondary' },
          {
            label: aplicando ? 'Cerrando…'
              : cierreTarget && !puedeCerrarseProyecto(cierreTarget)
                ? (cierreTarget.pago_cliente ? 'Bloqueado: saldos de contratista sin pagar' : 'Bloqueado: cobro del cliente pendiente')
                : 'Cerrar proyecto (queda de solo lectura)',
            onClick: cerrarProyecto, variant: 'primary', loading: aplicando,
          },
        ]}
      >
        {cierreTarget && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              Cierre formal del ciclo. El resumen es <strong>informativo</strong> — un pendiente
              no bloquea el cierre, <strong>excepto el pago del cliente y los saldos de
              contratista</strong>: no se cierra con cuenta por cobrar abierta ni con un
              saldo sin pagar.
            </p>
            {!puedeCerrarseProyecto(cierreTarget) && (
              <p className="text-xs text-red-700 bg-red-50 rounded px-2 py-1.5">
                ⛔ {cierreTarget.pago_cliente
                  ? 'Hay saldos de contratista sin pagar — regístralos en la ficha, tarjeta del contratista («Registrar pago del saldo»), y vuelve a cerrar.'
                  : 'Este proyecto se liquidó ANTICIPADAMENTE y el cobro al cliente sigue pendiente — registra el pago (sección "Por cobrar") y vuelve a cerrar.'}
              </p>
            )}
            <div className="border border-gray-200 rounded-lg divide-y divide-gray-100">
              {completitudCierre(cierreTarget).map(item => (
                <div key={item.clave} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="text-gray-700">{item.etiqueta}</span>
                  {item.ok ? (
                    <span className="text-emerald-700 text-xs font-semibold">✓ capturada</span>
                  ) : (
                    <span className="text-amber-700 text-xs font-semibold">
                      pendiente
                      {item.clave === 'evaluacion_cliente' && (
                        <Link to={`/sigp/proyectos/${cierreTarget.id}`}
                          className="ml-2 text-brand-700 underline underline-offset-2 font-medium">
                          capturarla en la ficha →
                        </Link>
                      )}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <label className="block text-xs text-gray-500">
              Notas de cierre / lecciones aprendidas (opcional)
              <textarea value={notasCierre} onChange={e => setNotasCierre(e.target.value)} rows={3}
                placeholder="Ej: el soporte del cliente tardó 3 semanas — pactar fecha límite en la próxima OC…"
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
          </div>
        )}
      </Modal>

      {/* B3b — liquidación del contratista (gate SST al día obligatorio) */}
      {liquidacionTarget && (
        <LiquidacionModal
          proyecto={liquidacionTarget}
          verificacion={gates[liquidacionTarget.id]}
          onClose={() => setLiquidacionTarget(null)}
          onDone={load}
        />
      )}

      {/* OC1 — datos de empresa (radicación + pie de las órdenes de compra) */}
      <ConfigEmpresaCard />
    </div>
  )
}
