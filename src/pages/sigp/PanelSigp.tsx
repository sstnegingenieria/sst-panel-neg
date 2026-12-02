// Panel SIGP — Tablero de indicadores de la Gerencia de Proyectos (v2).
//
// CAPA OFICIAL: los 5 indicadores de la Caracterización Integral del Área de
// Proyectos (documento controlado — evidencia ISO 9.1). CAPA OPERATIVA:
// apoyo de gestión diaria (sin estatus ISO). Cálculos client-side
// (utils/sigp/indicadores.ts); sin Cloud Functions nuevas.
//
// Dirección visual v2 (mockup panel_sigp_mockup_v2.html, alineado al Panel
// SST): hero "Así vamos" en gradiente verde→violeta con anillo de salud X/5;
// tarjetas KPI con chip de ícono (ACENTO = identidad del indicador),
// anillo conic (ESTADO = desempeño), pill con texto y sparkline en acento.
// Regla de color: identidad y estado NUNCA se mezclan; el estado siempre
// va acompañado de texto ("En meta"), nunca color solo.
import { useState, useEffect, useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
import { doc, getDoc, setDoc, collection, getDocs, Timestamp } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { useFirestore } from '../../hooks/useFirestore'
import { useAuth } from '../../contexts/AuthContext'
import { toast } from '../../components/shared/Toast'
import { fmtNum, fmtMoney } from '../../utils/sigp/formato'
import InputExpresion from '../../components/sigp/cotizaciones/InputExpresion'
import {
  SEMAFORO_COLOR, ACENTOS, etiquetaPeriodo, ultimosPeriodos,
  indPlanTrabajo, indCalidad, indPresupuesto, indSatisfaccion, indSst, indMargenReal,
  embudoDelMes, preventivosDelMes, gruposDonut,
  METAS_ISO_DEFAULT, metasIsoDe, ventaBaseDe,
} from '../../utils/sigp/indicadores'
import type { Periodo, ValorIndicador, Semaforo, MetasIso } from '../../utils/sigp/indicadores'
import {
  veProyectosUI, veOcUI, editaMetaIndicadoresUI,
  puedeRegistrarIndicadoresUI, editaMetasIsoUI,
} from '../../types/sigp/permisos'
import type { Proyecto } from '../../types/sigp/proyecto'
import { ventaAntesIvaDe, alcanzoEjecutado } from '../../types/sigp/proyecto'
import type { VersionCotizacion } from '../../types/sigp/cotizacion'
import type { Solicitud } from '../../types/sigp/solicitud'
import { estadoCensoConsecutivos } from '../../types/sigp/censoConsecutivos'
import type { CensoConsecutivos } from '../../types/sigp/censoConsecutivos'

/** Indicador "sin datos" (mismo shape que el `sinDatos` interno de
 *  indicadores.ts, no exportado): usado cuando el rol NO puede ver compras —
 *  ind. 3 nunca se calcula a medias, cuenta como sin datos en el anillo. */
const IND_SIN_DATOS: ValorIndicador = { valor: null, semaforo: null, numerador: 0, denominador: 0 }

interface DocConFecha { fecha_creacion?: { toDate?: () => Date } }

const hoy = new Date()
const periodoActual: Periodo = { anio: hoy.getFullYear(), mes: hoy.getMonth() + 1 }

const mesLargo = (p: Periodo) =>
  new Date(p.anio, p.mes - 1, 1).toLocaleDateString('es-CO', { month: 'long' })

// ── Identidad visual de cada indicador (acento = identidad) ──

type Acento = keyof typeof ACENTOS

const IDENTIDAD: Record<number, { acento: Acento; icono: ReactNode }> = {
  1: {
    acento: 'verde',
    icono: <svg viewBox="0 0 24 24" fill="none" stroke={ACENTOS.verde.tinta} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" /></svg>,
  },
  2: {
    acento: 'violeta',
    icono: <svg viewBox="0 0 24 24" fill="none" stroke={ACENTOS.violeta.tinta} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l3 6.9 7.6.6-5.8 5 1.8 7.4L12 17.8 5.4 21.9 7.2 14.5 1.4 9.5 9 8.9z" /></svg>,
  },
  3: {
    acento: 'ambar',
    icono: <svg viewBox="0 0 24 24" fill="none" stroke={ACENTOS.ambar.tinta} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18v12H3z" /><path d="M16 12h.01" /><path d="M3 10h18" /></svg>,
  },
  4: {
    acento: 'teal',
    icono: <svg viewBox="0 0 24 24" fill="none" stroke={ACENTOS.teal.tinta} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M8 14s1.5 2 4 2 4-2 4-2" /><path d="M9 9h.01M15 9h.01" /></svg>,
  },
  5: {
    acento: 'naranja',
    icono: <svg viewBox="0 0 24 24" fill="none" stroke={ACENTOS.naranja.tinta} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l8 4v6c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6z" /></svg>,
  },
}

/** Pill de estado con TEXTO (regla: el color de estado nunca va solo). */
const pillDe = (num: number, ind: ValorIndicador): { texto: string; s: Semaforo } | null => {
  if (ind.valor == null || !ind.semaforo) return null
  if (num === 3 && ind.valor > 110) return { texto: 'Sobre meta', s: ind.semaforo }
  if (ind.semaforo === 'verde') return { texto: 'En meta', s: 'verde' }
  return { texto: 'Bajo meta', s: ind.semaforo }
}

const PILL_CLS: Record<Semaforo, string> = {
  verde: 'bg-[#eef4e7] text-[#3C8B2E]',
  ambar: 'bg-[#fbf3da] text-[#8a6410]',
  rojo: 'bg-[#fbe4e4] text-[#a12b2b]',
}

// ── Tarjeta KPI ──

interface TarjetaProps {
  numero: number
  nombre: string
  meta: string
  frecuencia: string
  fuente: string
  ind: ValorIndicador
  subtitulo: string
  tendencia?: { etiqueta: string; valor: number | null }[]
  children?: ReactNode
}

function TarjetaKpi({ numero, nombre, meta, frecuencia, fuente, ind, subtitulo, tendencia, children }: TarjetaProps) {
  const idv = IDENTIDAD[numero]
  const acento = ACENTOS[idv.acento]
  const pill = pillDe(numero, ind)
  const estadoColor = ind.semaforo ? SEMAFORO_COLOR[ind.semaforo] : '#d1d5db'
  const anillo = ind.valor == null ? 0 : Math.min(ind.valor, 100)

  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-[18px] transition-all duration-150 hover:-translate-y-0.5 hover:shadow-lg flex flex-col">
      {/* head: chip de identidad + nombre + punto de estado */}
      <div className="flex items-center gap-3 mb-3.5">
        <div className="w-[38px] h-[38px] rounded-xl grid place-items-center flex-none" style={{ backgroundColor: acento.suave }}>
          <span className="w-5 h-5 block">{idv.icono}</span>
        </div>
        <p className="text-sm font-bold text-gray-800 leading-tight flex-1">
          <span className="text-[11px] font-extrabold text-gray-300">{numero} · </span>{nombre}
        </p>
        <span className="w-[11px] h-[11px] rounded-full flex-none" style={{ backgroundColor: estadoColor }} />
      </div>

      {/* body: anillo de desempeño + info */}
      <div className="flex items-center gap-4">
        <div className="w-[78px] h-[78px] rounded-full grid place-items-center flex-none"
          style={{ background: ind.valor == null ? '#edf0ec' : `conic-gradient(${estadoColor} ${anillo}%, #edf0ec 0)` }}>
          <b className="w-[58px] h-[58px] bg-white rounded-full grid place-items-center text-[15px] font-extrabold"
            style={{ color: ind.valor == null ? '#9aa1ab' : estadoColor }}>
            {ind.valor == null ? '—' : `${fmtNum(ind.valor)}%`}
          </b>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs text-gray-500 mb-2">{subtitulo}</p>
          <div className="flex items-center gap-1.5 flex-wrap">
            {pill ? (
              <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md ${PILL_CLS[pill.s]}`}>{pill.texto}</span>
            ) : (
              <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-gray-100 text-gray-400">Sin datos aún</span>
            )}
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">{frecuencia}</span>
          </div>
          {children}
        </div>
      </div>

      {/* sparkline en el ACENTO del indicador */}
      {tendencia && tendencia.some(t => t.valor != null) && (
        <div className="flex items-end gap-[3px] h-6 mt-3.5">
          {tendencia.map((t, i) => (
            <i key={i} className="flex-1 rounded-t-sm"
              title={`${t.etiqueta}: ${t.valor == null ? 'sin datos' : fmtNum(t.valor) + '%'}`}
              style={{
                height: `${t.valor == null ? 8 : Math.max(12, (Math.min(t.valor, 120) / 120) * 100)}%`,
                backgroundColor: t.valor == null ? '#e8eae7' : acento.base,
                opacity: i === tendencia.length - 1 ? 1 : 0.45,
              }} />
          ))}
        </div>
      )}

      <div className="mt-auto pt-2.5 border-t border-dashed border-gray-100 flex justify-between gap-2 text-[10.5px] text-gray-400 mt-3">
        <span>Meta {meta}</span>
        <span className="truncate" title={fuente}>Fuente: {fuente}</span>
      </div>
    </div>
  )
}

// ── Página ──

export default function PanelSigp() {
  const { getAll } = useFirestore()
  const { user } = useAuth()
  // 21-sep: el registro manual de indicadores suma a gestion_integral
  // (espejo de registraIndicadores() en reglas) — reemplaza al gate viejo
  // por puedeGestionarProyectosUI, que queda contenido en la lista nueva.
  const puedeRegistrarIndicadores = puedeRegistrarIndicadoresUI(user?.rol)

  const [periodo, setPeriodo] = useState<Periodo>(periodoActual)
  const [proyectos, setProyectos] = useState<Proyecto[]>([])
  const [canceladosExcluidos, setCanceladosExcluidos] = useState(0)
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([])
  const [visitas, setVisitas] = useState<DocConFecha[]>([])
  const [cotizaciones, setCotizaciones] = useState<DocConFecha[]>([])
  const [comprasMap, setComprasMap] = useState<Record<string, number>>({})
  const [sstManual, setSstManual] = useState<number | null>(null)
  const [sstInput, setSstInput] = useState('')
  const [loading, setLoading] = useState(true)
  // Margen real (operativo, 07-ago): meta editable en configuracion/indicadores.
  const [metaMargen, setMetaMargen] = useState<number | null>(null)
  const [editandoMeta, setEditandoMeta] = useState(false)
  const [metaPendiente, setMetaPendiente] = useState<number | undefined>(undefined)
  // Metas ISO (21-sep): las fija el SGI en configuracion/indicadores.metas_iso;
  // sin config → defaults de la Caracterización (metasIsoDe sanea).
  const [metasIso, setMetasIso] = useState<MetasIso>(METAS_ISO_DEFAULT)
  const [editandoMetasIso, setEditandoMetasIso] = useState(false)
  const [metasIsoForm, setMetasIsoForm] = useState<MetasIso>(METAS_ISO_DEFAULT)
  // Censo de consecutivos (20-oct): doc escrito SOLO por la CF programada;
  // el Panel lo lee y pinta el chip con LA FECHA del último censo.
  const [censo, setCenso] = useState<CensoConsecutivos | null>(null)

  const puedeVerCompras = veOcUI(user?.rol)
  // §16 (ii): comercial NO lee `proyectos` (regla puedeVerProyectos). El Panel
  // ni lo intenta — los indicadores que dependen de proyectos degradan con
  // nota; el resto (embudo comercial, solicitudes/visitas/cotizaciones) vive.
  const puedeVerProyectos = veProyectosUI(user?.rol)
  const docSst = `sst_${periodo.anio}-${String(periodo.mes).padStart(2, '0')}`

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [pr, so, vi, co, cp, cfg, cen] = await Promise.all([
        // try/catch propio: si la lectura fallara (p. ej. reglas más nuevas
        // que este build), degrada a [] sin tumbar el resto del Panel.
        puedeVerProyectos
          ? getAll('proyectos').catch(e => { console.warn('Panel: proyectos no legible — degradando', e); return [] })
          : Promise.resolve([]),
        getAll('solicitudes'), getAll('visitas'), getAll('cotizaciones'),
        // Ind. 3 (C3): el mapa de compras reales SOLO se consulta si el rol
        // puede verlas (veOcUI, alineado con la regla de `compras_proyecto`)
        // — nunca se calcula el indicador a medias.
        puedeVerCompras ? getDocs(collection(db, 'compras_proyecto')) : Promise.resolve(null),
        // Meta del indicador operativo "Margen real" — configuración editable
        // (gerencia_general/admin). Ausente/error → sin meta (sin semáforo).
        getDoc(doc(db, 'configuracion', 'indicadores')).catch(() => null),
        // Censo de consecutivos (lo escribe la CF programada; aquí solo lectura).
        getDoc(doc(db, 'configuracion', 'censo_consecutivos')).catch(() => null),
      ])
      // Cierre anticipado (28-sep): los CANCELADOS quedan FUERA de toda la
      // medición en este único punto — un cancelado con presupuesto completo
      // y cero ejecución distorsionaría los indicadores de todos los demás.
      // El conteo se conserva y se muestra: excluidos, no desaparecidos.
      const todosPr = pr as Proyecto[]
      setCanceladosExcluidos(todosPr.filter(x => x.estado === 'cancelado').length)
      const vivosPr = todosPr.filter(x => x.estado !== 'cancelado')  // sin acceso a proyectos → siempre []
      // 01-dic — margen sobre venta ANTES de IVA: los snapshots históricos no
      // traen valor_venta_antes_iva y se DERIVA de la versión de cotización
      // (inmutable), SOLO EN MEMORIA (cero escrituras sobre snapshots).
      // Acotado a los que pueden entrar al margen (desde 'ejecutado'); sin
      // versión legible, el proyecto queda FUERA del margen — jamás un
      // número con el IVA contado como utilidad.
      await Promise.all(vivosPr
        .filter(p => ventaBaseDe(p) == null && p.cotizacion_id && alcanzoEjecutado(p.estado))
        .map(async p => {
          try {
            const v = await getDoc(doc(db, 'cotizaciones', p.cotizacion_id!, 'versiones', String(p.cotizacion_version ?? 1)))
            if (v.exists()) {
              const base = ventaAntesIvaDe(v.data() as Pick<VersionCotizacion, 'totales'>)
              if (base != null) p.snapshot.valor_venta_antes_iva = base
            }
          } catch { /* sin lectura → fuera del margen, honesto */ }
        }))
      setProyectos(vivosPr)
      setSolicitudes(so as Solicitud[])
      setVisitas(vi as DocConFecha[])
      setCotizaciones(co as DocConFecha[])
      setComprasMap(cp
        ? Object.fromEntries(cp.docs.map(d => [d.id, (d.data().compras_ejecutadas_total as number) ?? 0]))
        : {})
      setMetaMargen(cfg?.exists() ? ((cfg.data().meta_margen_pct as number) ?? null) : null)
      setCenso(cen?.exists() ? (cen.data() as CensoConsecutivos) : null)
      const metas = metasIsoDe(cfg?.exists() ? (cfg.data() as { metas_iso?: Partial<MetasIso> }) : null)
      setMetasIso(metas)
      setMetasIsoForm(metas)
    } catch {
      toast('Error al cargar los datos del panel', 'error')
    } finally {
      setLoading(false)
    }
  }, [puedeVerCompras, puedeVerProyectos]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load() }, [load])

  // Ind. 5 — valor manual del periodo (colección `indicadores`, doc sst_YYYY-MM)
  useEffect(() => {
    setSstManual(null)
    getDoc(doc(db, 'indicadores', docSst))
      .then(s => {
        const v = s.exists() ? (s.data().valor as number) : null
        setSstManual(v)
        setSstInput(v != null ? String(v) : '')
      })
      .catch(() => {})
  }, [docSst])

  const guardarSst = async () => {
    const v = Number(sstInput.replace(',', '.'))
    if (!Number.isFinite(v) || v < 0 || v > 100) { toast('Valor inválido (0–100)', 'error'); return }
    try {
      await setDoc(doc(db, 'indicadores', docSst), {
        valor: v, fuente: 'manual', por: user?.uid ?? '', fecha: Timestamp.now(),
      })
      setSstManual(v)
      toast('Indicador SST registrado (manual)')
    } catch { toast('No se pudo guardar el registro manual', 'error') }
  }

  // Margen real (operativo) — misma degradación que el ind. 3: sin veOcUI NI
  // SE CALCULA (dato económico).
  const margenReal = useMemo(
    () => puedeVerCompras ? indMargenReal(proyectos, comprasMap, metaMargen) : null,
    [proyectos, comprasMap, metaMargen, puedeVerCompras],
  )
  // Rojo con label PROPIO (decisión Giovanny 07-ago): "Muy bajo meta" — el
  // estado no depende solo del color (ámbar conserva "Bajo meta").
  const margenPillBase = margenReal && margenReal.valor != null
    ? pillDe(0, { valor: margenReal.valor, semaforo: margenReal.semaforo, numerador: 0, denominador: 0 })
    : null
  const margenPill = margenPillBase && margenPillBase.s === 'rojo'
    ? { ...margenPillBase, texto: 'Muy bajo meta' }
    : margenPillBase

  // Censo de consecutivos — el chip dice SIEMPRE cuándo se verificó; sin doc
  // o censo vencido el estado es "no sé" (alerta), aunque el último resultado
  // haya sido limpio: un ✓ sin fecha vigente sería peor que nada.
  const censoEstado = useMemo(() => estadoCensoConsecutivos(censo, Date.now()), [censo])
  const censoFecha = censo?.fecha?.toDate
    ? censo.fecha.toDate().toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' })
    : null
  const censoSeriesMal = useMemo(
    () => censo?.series
      ? Object.entries(censo.series)
          .filter(([, s]) => (s.sin_documentar?.length ?? 0) > 0)
          .map(([clave, s]) => `${clave}: ${s.sin_documentar.join(', ')}`)
      : [],
    [censo],
  )

  const guardarMeta = async () => {
    if (metaPendiente == null || !Number.isFinite(metaPendiente) || metaPendiente < 0) {
      toast('Valor inválido', 'error'); return
    }
    try {
      await setDoc(doc(db, 'configuracion', 'indicadores'), {
        meta_margen_pct: metaPendiente, actualizado_por: user?.uid ?? '', fecha_actualizacion: Timestamp.now(),
      }, { merge: true })
      setMetaMargen(metaPendiente)
      setEditandoMeta(false)
      toast('Meta de margen actualizada')
    } catch { toast('No se pudo guardar la meta', 'error') }
  }

  // 21-sep — metas ISO (SGI): merge del campo metas_iso; la regla de GI tiene
  // hasOnly que excluye meta_margen_pct (esa sigue de GG por el match genérico).
  const guardarMetasIso = async () => {
    const campos = Object.values(metasIsoForm)
    if (campos.some(v => !Number.isFinite(v) || v <= 0 || v > 200)
        || metasIsoForm.presupuesto_min >= metasIsoForm.presupuesto_max) {
      toast('Metas inválidas (1–200; banda del presupuesto con min < max)', 'error')
      return
    }
    try {
      await setDoc(doc(db, 'configuracion', 'indicadores'), {
        metas_iso: { ...metasIsoForm },
        actualizado_por: user?.uid ?? '', fecha_actualizacion: Timestamp.now(),
      }, { merge: true })
      setMetasIso({ ...metasIsoForm })
      setEditandoMetasIso(false)
      toast('Metas ISO actualizadas')
    } catch { toast('No se pudieron guardar las metas', 'error') }
  }

  // ── Cálculos ──
  // §16 (ii): los indicadores que se calculan de `proyectos` degradan a
  // IND_SIN_DATOS para comercial (nota "requiere acceso a proyectos" en la
  // tarjeta) — nunca un 0% falso calculado sobre una lista vacía.
  const ind1 = useMemo(() => puedeVerProyectos ? indPlanTrabajo(proyectos, metasIso) : IND_SIN_DATOS, [proyectos, puedeVerProyectos, metasIso])
  const ind2 = useMemo(() => puedeVerProyectos ? indCalidad(proyectos, periodo, metasIso) : IND_SIN_DATOS, [proyectos, periodo, puedeVerProyectos, metasIso])
  // Ind. 3 (C3): dato económico — sin permisos de compras, NUNCA se calcula a
  // medias (queda como "sin datos", cuenta igual en el anillo de salud).
  const ind3 = useMemo(
    () => puedeVerCompras ? indPresupuesto(proyectos, comprasMap, metasIso) : IND_SIN_DATOS,
    [proyectos, comprasMap, puedeVerCompras, metasIso],
  )
  const ind4 = useMemo(() => puedeVerProyectos ? indSatisfaccion(proyectos, periodo, metasIso) : IND_SIN_DATOS, [proyectos, periodo, puedeVerProyectos, metasIso])
  const ind5 = useMemo(() => indSst(sstManual, metasIso), [sstManual, metasIso])
  const indicadores = [ind1, ind2, ind3, ind4, ind5]

  const enMeta = indicadores.filter(i => i.semaforo === 'verde').length
  const sinDatos = indicadores.filter(i => i.valor == null).length
  const conAlerta = indicadores.filter(i => i.semaforo && i.semaforo !== 'verde').length

  const fraseResumen = sinDatos === 5
    ? 'El periodo aún no tiene registros — los indicadores se encienden solos a medida que el equipo opera.'
    : conAlerta === 0 && sinDatos === 0
      ? `Vamos muy bien: los 5 indicadores del proceso están en meta este mes.`
      : `${enMeta} de los 5 indicadores del proceso están en meta este mes${conAlerta > 0 ? `; ${conAlerta} requiere${conAlerta > 1 ? 'n' : ''} atención` : ''}${sinDatos > 0 ? ` (${sinDatos} sin datos aún)` : ''}.`

  const tend2 = useMemo(() => puedeVerProyectos ? ultimosPeriodos(periodo, 6).map(per => ({
    etiqueta: etiquetaPeriodo(per), valor: indCalidad(proyectos, per, metasIso).valor,
  })) : undefined, [periodo, proyectos, puedeVerProyectos, metasIso])
  const tend4 = useMemo(() => puedeVerProyectos ? ultimosPeriodos(periodo, 6).map(per => ({
    etiqueta: etiquetaPeriodo(per), valor: indSatisfaccion(proyectos, per, metasIso).valor,
  })) : undefined, [periodo, proyectos, puedeVerProyectos, metasIso])

  const donut = useMemo(() => gruposDonut(proyectos), [proyectos])
  const totalDonut = donut.reduce((s, g) => s + g.count, 0)
  const DONUT_COLORES = [ACENTOS.teal.base, ACENTOS.verde.base, ACENTOS.violeta.base, ACENTOS.naranja.base, ACENTOS.ambar.base]
  const donutCss = useMemo(() => {
    if (totalDonut === 0) return '#edf0ec'
    let acc = 0
    const stops = donut.map((g, i) => {
      const desde = (acc / totalDonut) * 100
      acc += g.count
      const hasta = (acc / totalDonut) * 100
      return `${DONUT_COLORES[i]} ${desde}% ${hasta}%`
    })
    return `conic-gradient(${stops.join(',')})`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [donut, totalDonut])

  const embudo = useMemo(() => embudoDelMes(solicitudes, visitas, cotizaciones, proyectos, periodo),
    [solicitudes, visitas, cotizaciones, proyectos, periodo])
  const preventivos = useMemo(() => preventivosDelMes(solicitudes, proyectos, periodo), [solicitudes, proyectos, periodo])

  const RAMPA_FUNNEL = ['#628E3A', '#6a9642', '#7fa85c', '#98bd7a']
  // §16 (ii): el embudo COMERCIAL se conserva para todos; solo el tramo de
  // proyectos degrada sin acceso (— en vez de un 0 falso).
  const pasosEmbudo: [string, number | null][] = [
    ['Solicitudes', embudo.solicitudes],
    ['Visitas técnicas', embudo.visitas],
    ['Cotizaciones', embudo.cotizaciones],
    ['Proyectos', puedeVerProyectos ? embudo.proyectos : null],
  ]
  const conversion = puedeVerProyectos && embudo.solicitudes > 0
    ? (embudo.proyectos / embudo.solicitudes) * 100 : null

  return (
    <div className="max-w-6xl mx-auto space-y-5">

      {/* ═══ HERO "Así vamos" — gradiente verde→violeta ═══ */}
      <div className="relative overflow-hidden rounded-2xl text-white px-7 py-6 flex flex-wrap items-center gap-6"
        style={{ background: 'linear-gradient(120deg,#5b8636 0%,#6E56CF 155%)' }}>
        <div className="absolute -right-10 -top-10 w-64 h-64 rounded-full bg-white/5 pointer-events-none" />
        <div className="flex-1 min-w-[260px] relative">
          <p className="text-xs font-bold tracking-[1.2px] uppercase opacity-85">Panel SIGP · Gerencia de Proyectos</p>
          <h1 className="text-3xl font-extrabold tracking-tight mt-1 mb-2">Así vamos en {mesLargo(periodo)} 👷</h1>
          <p className="text-[15px] opacity-95 max-w-xl">{fraseResumen}</p>
          <span className="inline-flex items-center gap-2 mt-3.5 bg-white/15 px-3 py-1.5 rounded-full text-[11.5px] font-semibold">
            🎯 Seguimiento ISO 9.1 · Caracterización del proceso · Responsable: Gerente de Proyectos
          </span>
        </div>
        <div className="text-center relative flex-none">
          <label className="inline-flex items-center gap-2 bg-white/15 px-3 py-1.5 rounded-lg text-[13px] font-semibold mb-3 cursor-pointer">
            📅
            <input type="month"
              value={`${periodo.anio}-${String(periodo.mes).padStart(2, '0')}`}
              onChange={e => {
                const [a, m] = e.target.value.split('-').map(Number)
                if (a && m) setPeriodo({ anio: a, mes: m })
              }}
              className="bg-transparent text-white text-[13px] font-semibold focus:outline-none [color-scheme:dark]" />
          </label>
          <div className="w-[132px] h-[132px] rounded-full grid place-items-center mx-auto"
            style={{ background: `conic-gradient(#fff ${(enMeta / 5) * 100}%, rgba(255,255,255,.28) 0)` }}>
            <div className="w-[104px] h-[104px] rounded-full grid place-items-center"
              style={{ background: 'linear-gradient(135deg,#5b8636,#527a30)' }}>
              <span className="text-[38px] font-extrabold leading-none">{enMeta}<small className="text-base opacity-85">/5</small></span>
            </div>
          </div>
          <p className="text-[11.5px] mt-2 opacity-90">indicadores en meta</p>
        </div>
      </div>

      {loading ? (
        <p className="py-16 text-center text-sm text-gray-400">Cargando indicadores…</p>
      ) : (
        <>
          {/* ═══ CAPA OFICIAL ═══ */}
          <div>
            <p className="text-xs font-extrabold text-gray-500 uppercase tracking-wide mt-1 mb-0.5 px-1">
              Indicadores oficiales del proceso <span className="normal-case font-semibold text-gray-400">· la evidencia de seguimiento y medición (ISO 9001 / 14001 / 45001)</span>
            </p>
            <div className="flex items-center justify-between px-1 mb-3">
              <p className="text-xs text-gray-400">
                Cada tarjeta se calcula sola desde el sistema. Anillo = desempeño vs. meta · color del ícono = identidad del indicador.
              </p>
              {editaMetasIsoUI(user?.rol) && (
                <button onClick={() => setEditandoMetasIso(v => !v)}
                  className="text-[11px] px-2.5 py-1 rounded border border-gray-300 text-gray-600 hover:bg-gray-50 flex-shrink-0 ml-3">
                  ⚙ Metas ISO
                </button>
              )}
            </div>
            {editandoMetasIso && (
              <div className="rounded-xl border border-gray-200 bg-white p-4 mb-4">
                <p className="text-xs font-bold text-gray-700 mb-0.5">Metas de los indicadores oficiales</p>
                <p className="text-[11px] text-gray-400 mb-3">
                  Las fija Gestión Integral (SGI). El tramo de alerta ámbar conserva su ancho de siempre bajo cada meta.
                  La meta del margen operativo es aparte (Gerencia General).
                </p>
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                  {([
                    ['plan_min', '1 · Plan ≥'],
                    ['calidad_min', '2 · Calidad ≥'],
                    ['presupuesto_min', '3 · Presup. desde'],
                    ['presupuesto_max', '3 · Presup. hasta'],
                    ['satisfaccion_min', '4 · Satisfacción ≥'],
                    ['sst_min', '5 · SST ≥'],
                  ] as [keyof MetasIso, string][]).map(([k, label]) => (
                    <label key={k} className="text-[11px] text-gray-500">
                      {label}
                      <input type="number" value={metasIsoForm[k]} min={1} max={200}
                        onChange={e => setMetasIsoForm(f => ({ ...f, [k]: Number(e.target.value) }))}
                        className="mt-1 w-full text-xs px-2 py-1 border border-gray-200 rounded text-right font-mono focus:outline-none focus:ring-1 focus:ring-brand-300" />
                    </label>
                  ))}
                </div>
                <div className="flex items-center gap-2 mt-3">
                  <button onClick={guardarMetasIso}
                    className="text-xs px-3 py-1.5 rounded-lg bg-brand-700 hover:bg-brand-800 text-white font-medium">
                    Guardar metas
                  </button>
                  <button onClick={() => { setMetasIsoForm(metasIso); setEditandoMetasIso(false) }}
                    className="text-xs px-3 py-1.5 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50">
                    Cancelar
                  </button>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              <TarjetaKpi numero={1} nombre="Cumplimiento del plan de trabajo"
                meta={`${fmtNum(metasIso.plan_min)}–100 %`} frecuencia="Mensual" fuente="SIGP · plan de actividades" ind={ind1}
                subtitulo={!puedeVerProyectos ? 'Requiere acceso a proyectos'
                  : ind1.valor != null ? `${ind1.numerador} / ${ind1.denominador} actividades ejecutadas (corte)` : 'Se calcula del plan de actividades de los proyectos en gestión'} />

              <TarjetaKpi numero={2} nombre="Características técnicas y calidad"
                meta={`≥ ${fmtNum(metasIso.calidad_min)} %`} frecuencia="Por proyecto" fuente="acta de entrega · calidad 1–5" ind={ind2} tendencia={tend2}
                subtitulo={!puedeVerProyectos ? 'Requiere acceso a proyectos'
                  : ind2.valor != null ? `${ind2.numerador} / ${ind2.denominador} entregas con calif. ≥ 4` : 'Entregas del periodo con calificación de calidad'} />

              <TarjetaKpi numero={3} nombre="Proyección presupuestal"
                meta={`${fmtNum(metasIso.presupuesto_min)}–${fmtNum(metasIso.presupuesto_max)} %`} frecuencia="Mensual" fuente="preliquidación · costo/presupuesto (OCs + menores + reembolsos)" ind={ind3}
                subtitulo={
                  !puedeVerCompras
                    ? 'Dato económico — requiere permisos de compras'
                    : ind3.valor != null ? 'Σ ejecutado / Σ presupuestado (corte)' : 'Requiere el costo ejecutado en la preliquidación'
                } />

              <TarjetaKpi numero={4} nombre="Satisfacción del cliente"
                meta={`≥ ${fmtNum(metasIso.satisfaccion_min)} %`} frecuencia="Por proyecto" fuente="encuesta al cierre · 1–5" ind={ind4} tendencia={tend4}
                subtitulo={!puedeVerProyectos ? 'Requiere acceso a proyectos'
                  : ind4.valor != null ? `${ind4.numerador} / ${ind4.denominador} encuestas con puntaje ≥ 4` : 'Encuestas de satisfacción del periodo'} />

              <TarjetaKpi numero={5} nombre="Requisitos ambientales y SST"
                meta={`≥ ${fmtNum(metasIso.sst_min)} %`} frecuencia="Mensual" fuente="Panel SST · proceso cruzado" ind={ind5}
                subtitulo={sstManual != null ? 'Registro manual del periodo (Panel SST)' : 'Aún sin integración con el Panel SST'}>
                {puedeRegistrarIndicadores && (
                  <div className="flex items-center gap-1.5 mt-2">
                    <input value={sstInput} onChange={e => setSstInput(e.target.value)} placeholder="%"
                      className="w-16 text-xs px-2 py-1 border border-gray-200 rounded text-right font-mono focus:outline-none focus:ring-1 focus:ring-brand-300" />
                    <button onClick={guardarSst}
                      className="text-[11px] px-2 py-1 rounded border border-gray-300 text-gray-600 hover:bg-gray-50">
                      Registrar manual
                    </button>
                  </div>
                )}
              </TarjetaKpi>

              {/* Nota de integración (ind. 5) */}
              <div className="rounded-2xl border border-dashed border-gray-300 bg-[#fbfcfa] p-[18px] flex flex-col justify-center">
                <p className="text-sm font-bold text-gray-700 mb-1.5">Nota de integración</p>
                <p className="text-xs text-gray-500">
                  El indicador <b>5</b> se alimenta del <b>Panel SST</b> (proceso cruzado). Hasta la integración con esa
                  área puede registrarse manual — marcado como "registro manual" — sin afectar los otros cuatro.
                </p>
              </div>
            </div>
          </div>

          {/* ═══ CAPA OPERATIVA ═══ */}
          <div>
            <p className="text-xs font-extrabold text-gray-500 uppercase tracking-wide mt-2 mb-0.5 px-1">
              Gestión operativa <span className="normal-case font-semibold text-gray-400">· apoyo para el día a día (sin estatus ISO)</span>
            </p>
            <p className="text-xs text-gray-400 px-1 mb-3">Indicadores anticipados del área. No son indicadores oficiales de la caracterización.</p>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Donut categórica: proyectos por estado agrupado */}
              <div className="bg-white rounded-2xl border border-gray-200 p-[18px]">
                <h3 className="text-[13.5px] font-bold text-gray-800 mb-4">Proyectos por estado agrupado</h3>
                {!puedeVerProyectos ? (
                  <p className="text-sm text-gray-400 py-6 text-center">Requiere acceso a proyectos.</p>
                ) : totalDonut === 0 ? (
                  <p className="text-sm text-gray-400 py-6 text-center">Sin proyectos activos aún.</p>
                ) : (
                  <div className="flex items-center gap-4">
                    <div className="w-[132px] h-[132px] rounded-full relative flex-none" style={{ background: donutCss }}>
                      <div className="absolute inset-[22px] bg-white rounded-full grid place-items-center text-center">
                        <span className="text-xl font-extrabold text-gray-800 leading-none">
                          {totalDonut}
                          <small className="block text-[9.5px] text-gray-400 font-semibold">activos</small>
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5 text-[11.5px] flex-1">
                      {donut.map((g, i) => (
                        <div key={g.key} className="flex items-center gap-2">
                          <span className="w-[9px] h-[9px] rounded flex-none" style={{ backgroundColor: DONUT_COLORES[i] }} />
                          <span className="text-gray-600">{g.label}</span>
                          <b className="ml-auto font-mono text-gray-800">{g.count}</b>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-gray-400 mt-3.5">
                  Alcance de Proyectos: hasta <b>enviado a facturación</b>.
                  {canceladosExcluidos > 0 && <> · <b>{canceladosExcluidos}</b> cancelado(s) excluido(s) de la medición.</>}
                </p>
              </div>

              {/* Embudo comercial (funnel verde, rampa ordinal) */}
              <div className="bg-white rounded-2xl border border-gray-200 p-[18px]">
                <h3 className="text-[13.5px] font-bold text-gray-800 mb-4">Embudo comercial · {mesLargo(periodo)}</h3>
                <div className="flex flex-col gap-2">
                  {pasosEmbudo.map(([label, n], i) => (
                    <div key={label}
                      className="flex justify-between items-center rounded-lg px-3.5 py-2 text-white text-[12.5px] font-semibold"
                      style={{ backgroundColor: RAMPA_FUNNEL[i], marginLeft: i * 6, marginRight: i * 6 }}>
                      {label} <span className="text-[15px] font-extrabold">{n ?? '—'}</span>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-gray-400 mt-3.5">
                  {!puedeVerProyectos ? 'El tramo de proyectos requiere acceso a proyectos.'
                    : conversion == null ? 'Sin solicitudes en el periodo.' : <>Conversión solicitud → proyecto: <b>{fmtNum(conversion)}%</b></>}
                </p>
              </div>

              {/* Preventivos IHS (tiles) */}
              <div className="bg-white rounded-2xl border border-gray-200 p-[18px]">
                <h3 className="text-[13.5px] font-bold text-gray-800 mb-4">Preventivos · {mesLargo(periodo)}</h3>
                {!puedeVerProyectos ? (
                  <p className="text-sm text-gray-400 py-6 text-center">Requiere acceso a proyectos.</p>
                ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {([
                    ['Programados', preventivos.programados, ACENTOS.verde.base],
                    ['Ejecutados', preventivos.ejecutados, ACENTOS.teal.base],
                    ['En ejecución', preventivos.enEjecucion, ACENTOS.ambar.base],
                    ['Pendientes', preventivos.pendientes, SEMAFORO_COLOR.rojo],
                  ] as [string, number, string][]).map(([label, n, color]) => (
                    <div key={label} className="rounded-xl py-2.5 text-center bg-[#f5f7f4]">
                      <p className="text-[22px] font-extrabold leading-tight" style={{ color }}>{n}</p>
                      <p className="text-[10.5px] text-gray-500">{label}</p>
                    </div>
                  ))}
                  <div className="col-span-2 rounded-xl py-2.5 text-center bg-[#eef4e7]">
                    <p className="text-[22px] font-extrabold leading-tight text-[#4d712c]">{preventivos.entregablesOk}</p>
                    <p className="text-[10.5px] text-[#4d712c]">Con entregables del cliente completos (3/3)</p>
                  </div>
                </div>
                )}
              </div>

              {/* Margen real — indicador OPERATIVO (no ISO oficial) */}
              <div className="bg-white rounded-2xl border border-gray-200 p-[18px] flex flex-col">
                <div className="flex items-center gap-2 mb-4">
                  <h3 className="text-[13.5px] font-bold text-gray-800">💰 Margen real</h3>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">operativo</span>
                </div>

                {margenReal === null ? (
                  <div className="flex-1">
                    <p className="text-2xl font-extrabold text-gray-300 leading-none">—</p>
                    <p className="text-xs text-gray-400 mt-2">Dato económico — requiere permisos de compras</p>
                  </div>
                ) : margenReal.valor === null ? (
                  <div className="flex-1 py-6 text-center">
                    <p className="text-sm text-gray-400">Sin datos aún</p>
                    {margenReal.excluidos_sin_base > 0 && (
                      <p className="text-[11px] text-amber-700 mt-1" data-margen="excluidos-sin-base">
                        {margenReal.excluidos_sin_base} proyecto(s) excluido(s) por falta de base
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1.5">
                      <span className="text-2xl font-extrabold text-gray-800 leading-none">{fmtNum(margenReal.valor)}%</span>
                      {margenPill && (
                        <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md ${PILL_CLS[margenPill.s]}`}>{margenPill.texto}</span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500">
                      utilidad {fmtMoney(margenReal.utilidad)} de {fmtMoney(margenReal.venta)} · {margenReal.proyectos} proyecto(s) ejecutado(s)+
                    </p>
                    <p className="text-[11px] text-gray-400 mt-1">venta pactada − costo real (canasta completa de compras)</p>
                    {/* Punto C (02-dic): la exclusión por falta de base se DICE —
                        excluir sin avisar movería el agregado en silencio. */}
                    {margenReal.excluidos_sin_base > 0 && (
                      <p className="text-[11px] text-amber-700 mt-1" data-margen="excluidos-sin-base"
                        title="Proyectos ejecutados sin venta antes de IVA legible (ni congelada ni derivable de su versión de cotización): quedan fuera del agregado en vez de contarse con el IVA adentro.">
                        {margenReal.excluidos_sin_base} proyecto(s) excluido(s) por falta de base
                      </p>
                    )}
                  </div>
                )}

                <div className="mt-3.5 pt-2.5 border-t border-dashed border-gray-100">
                  {editandoMeta ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-gray-500">Meta:</span>
                      <InputExpresion valor={metaPendiente} onValor={setMetaPendiente}
                        className="w-16 text-xs px-2 py-1 border border-gray-200 rounded text-right font-mono focus:outline-none focus:ring-1 focus:ring-brand-300"
                        placeholder="%" />
                      <button onClick={guardarMeta}
                        className="text-[11px] px-2 py-1 rounded border border-gray-300 text-gray-600 hover:bg-gray-50">
                        Guardar
                      </button>
                      <button onClick={() => setEditandoMeta(false)} className="text-[11px] text-gray-400 hover:text-gray-600">
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
                      <span>{metaMargen != null ? `Meta: ${fmtNum(metaMargen)}%` : 'Meta: sin definir'}</span>
                      {editaMetaIndicadoresUI(user?.rol) && (
                        <button onClick={() => { setMetaPendiente(metaMargen ?? undefined); setEditandoMeta(true) }}
                          className="text-gray-400 hover:text-gray-600" title="Editar meta">
                          ⚙
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Censo de consecutivos — señal PROGRAMADA (Cloud Scheduler,
                lunes 07:00 Bogotá). El Panel solo LEE el doc que escribe la
                CF; la fecha del censo es parte del mensaje en los 4 estados. */}
            {censoEstado.estado === 'sin_censo' && (
              <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-[12px] text-gray-500">
                🔢 Censo de consecutivos: aún sin correr — se ejecuta automáticamente cada lunes a las 7:00 a.m.
              </div>
            )}
            {censoEstado.estado === 'vencido' && (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-[12px] text-amber-800">
                ⚠ <span className="font-bold">Censo de consecutivos VENCIDO</span> — último: {censoFecha} (hace {censoEstado.diasDesde} días).
                El resultado de entonces ya no se puede dar por vigente; si esto persiste, el proceso programado está caído.
              </div>
            )}
            {censoEstado.estado === 'ok' && (
              <div className="mt-4 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-[12px] text-gray-600 flex flex-wrap items-center gap-x-2">
                <span className="font-semibold text-[#3C8B2E]">🔢 Series de consecutivos contiguas ✓</span>
                <span className="text-gray-400">· censo del {censoFecha}</span>
              </div>
            )}
            {censoEstado.estado === 'huecos' && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-[12px] text-red-700">
                <span className="font-bold">⚠ {censo?.total_sin_documentar} número(s) de consecutivo sin explicar</span>
                <span className="text-red-500"> · censo del {censoFecha}</span>
                {censoSeriesMal.length > 0 && (
                  <span className="block mt-0.5 font-mono text-[11px]">{censoSeriesMal.join(' · ')}</span>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
