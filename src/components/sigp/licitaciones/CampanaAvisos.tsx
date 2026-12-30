/**
 * LA CAMPANA DE AVISOS — la superficie donde la obligación de cierre se LEE.
 *
 * Parte del punto 6, no un extra: antes de esto `gerencia_general` y
 * `gerencia_administrativa` no tenían NINGUNA superficie donde ver una
 * notificación, así que el aviso se escribía y nadie lo veía (§7.1 del diseño).
 *
 * Marca, no bloquea: la campana informa y lleva al proceso. Abrir el aviso
 * registra `leido_en` para la métrica de latencia, pero **no apaga la
 * obligación** — eso solo lo hace un movimiento con nombre.
 *
 * Marca NEG: verde `brand-600`/`brand-700`, lima `accent` con moderación,
 * tarjeta blanca con borde 1px. Cero azul.
 */
import { Fragment, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAvisosCierre } from '../../../hooks/sigp/useAvisosCierre'
import type { AvisoEnCampana } from '../../../hooks/sigp/useAvisosCierre'
import type { NivelAviso } from '../../../utils/sigp/obligacionCierre'
import type { GrupoResumen, ItemResumen } from '../../../utils/sigp/resumenDiario'

/** Encabezado de cada grupo del resumen. «venció» va aparte, en un renglón. */
const GRUPO_LABEL: Record<Exclude<GrupoResumen, 'vencio'>, string> = {
  manifestar_hoy: 'Hoy vence el plazo para manifestar',
  cierra_hoy: 'Cierran hoy',
  manifestar: 'Por manifestar',
  cierra_manana: 'Cierran mañana',
  cierra_pronto: 'Cierran en 3 días hábiles o menos',
}

const diaCorto = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })

/** La lista del resumen diario, lo más urgente primero. */
function ListaResumen({ items, onIr }: { items: ItemResumen[]; onIr: (ruta: string) => void }) {
  const vencidos = items.filter((i) => i.grupo === 'vencio')
  const grupos = (Object.keys(GRUPO_LABEL) as (keyof typeof GRUPO_LABEL)[])
    .map((g) => [g, items.filter((i) => i.grupo === g)] as const)
    .filter(([, lista]) => lista.length > 0)
  return (
    <div className="bg-gray-50 border-b border-gray-200">
      {grupos.map(([g, lista]) => (
        <div key={g}>
          <h4 className="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            {GRUPO_LABEL[g]} ({lista.length})
          </h4>
          {lista.map((i) => (
            <button
              key={i.licitacion_id}
              type="button"
              onClick={() => onIr(i.ruta)}
              className="w-full text-left px-4 py-2 hover:bg-brand-50"
            >
              <p className="text-xs font-semibold text-brand-700 break-words">
                {i.rotulo} · {diaCorto(i.fecha)}
              </p>
              <p className="text-xs text-gray-700 leading-snug break-words">{i.entidad} · {i.objeto}</p>
              {i.nota !== '' && <p className="text-[11px] text-amber-700 leading-snug">{i.nota}</p>}
            </button>
          ))}
        </div>
      ))}
      {vencidos.length > 0 && (
        <p className="px-4 py-3 text-xs text-gray-700 leading-relaxed">
          Vencieron sin que nadie los moviera ({vencidos.length}):{' '}
          {vencidos.map((i, k) => (
            <Fragment key={i.licitacion_id}>
              <button type="button" onClick={() => onIr(i.ruta)}
                className="text-left break-words text-brand-700 hover:underline">
                {i.rotulo}{k < vencidos.length - 1 ? ',' : ''}
              </button>{' '}
            </Fragment>
          ))}
        </p>
      )}
    </div>
  )
}

/**
 * El color dice URGENCIA, no identidad. T3 es un aviso con tiempo (ámbar), T1
 * es el escalado (rojo) y T0 es el hecho consumado (gris oscuro: ya no hay
 * nada que correr, hay algo que explicar).
 */
const CHIP_NIVEL: Record<NivelAviso, { texto: string; clase: string }> = {
  T3: { texto: '3 días hábiles', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
  T1: { texto: 'último día hábil', clase: 'bg-red-50 text-red-700 border-red-200' },
  T0: { texto: 'cerró sin movimiento', clase: 'bg-gray-100 text-gray-700 border-gray-300' },
  // Manifestación (27-dic-2026): mismo código de urgencia que el cierre —
  // ámbar con tiempo, rojo el último día—, con el texto que dice de QUÉ plazo
  // se trata. Sin un M0: una manifestación vencida no manda aviso.
  M3: { texto: 'manifestar · 3 días hábiles', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
  M1: { texto: 'manifestar · último día', clase: 'bg-red-50 text-red-700 border-red-200' },
}

/** "hace 3 h" / "hace 2 d" — el cuándo importa más que la hora exacta. */
function hace(iso: string | null): string {
  if (iso === null) return ''
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms) || ms < 0) return ''
  const min = Math.floor(ms / 60_000)
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.floor(h / 24)
  return `hace ${d} d`
}

function FilaAviso({ aviso, onAbrir, desplegado }: {
  aviso: AvisoEnCampana; onAbrir: () => void; desplegado?: boolean
}) {
  const chip = aviso.nivel === null ? null : CHIP_NIVEL[aviso.nivel]
  const navegable = aviso.ruta !== null

  return (
    <button
      type="button"
      onClick={onAbrir}
      // Un aviso sin ruta no es clickeable, pero TAMPOCO se oculta: se muestra
      // sin acción en vez de desaparecer.
      disabled={!navegable}
      aria-expanded={desplegado}
      className={
        'w-full text-left px-4 py-3 border-b border-gray-100 last:border-b-0 transition '
        + (navegable ? 'hover:bg-brand-50 cursor-pointer' : 'cursor-default')
        + (aviso.leido ? '' : ' bg-brand-50/40')
      }
    >
      <div className="flex items-start gap-2">
        {!aviso.leido && (
          <span className="mt-1.5 w-2 h-2 rounded-full bg-brand-600 flex-shrink-0"
            aria-label="sin leer" />
        )}
        <div className={'min-w-0 flex-1' + (aviso.leido ? ' pl-4' : '')}>
          <div className="flex items-start justify-between gap-2">
            <p className={'text-sm leading-snug ' + (aviso.leido ? 'text-gray-700' : 'text-gray-900 font-semibold')}>
              {aviso.titulo || '(aviso sin título)'}
            </p>
            <span className="text-[10px] text-gray-400 whitespace-nowrap flex-shrink-0 mt-0.5">
              {hace(aviso.fecha_iso)}
            </span>
          </div>
          <p className="mt-1 text-xs text-gray-600 leading-snug">{aviso.mensaje}</p>
          {chip !== null && (
            <span className={'inline-block mt-2 px-2 py-0.5 rounded-full border text-[10px] font-semibold ' + chip.clase}>
              {chip.texto}
            </span>
          )}
        </div>
      </div>
    </button>
  )
}

export default function CampanaAvisos() {
  const { avisos, sinLeer, cargando, error, marcarLeido, marcarTodosLeidos } = useAvisosCierre()
  const [abierta, setAbierta] = useState(false)
  const [desplegado, setDesplegado] = useState<string | null>(null)
  const caja = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  // Cerrar al hacer clic fuera y con Escape.
  useEffect(() => {
    if (!abierta) return
    const fuera = (e: MouseEvent) => {
      if (caja.current !== null && !caja.current.contains(e.target as Node)) setAbierta(false)
    }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierta(false) }
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', fuera)
      document.removeEventListener('keydown', esc)
    }
  }, [abierta])

  const abrir = async (aviso: AvisoEnCampana) => {
    // Marcar leído es best-effort: si falla, la navegación NO se bloquea —
    // llegar al proceso importa más que la métrica.
    try { await marcarLeido(aviso.id) } catch { /* la métrica no frena el flujo */ }
    // El resumen no lleva a ninguna parte: se despliega ahí mismo.
    if (aviso.items.length > 0) {
      setDesplegado((d) => (d === aviso.id ? null : aviso.id))
      return
    }
    setAbierta(false)
    if (aviso.ruta !== null) navigate(aviso.ruta)
  }

  const irA = (ruta: string) => {
    setAbierta(false)
    navigate(ruta)
  }

  return (
    <div className="relative" ref={caja}>
      <button
        type="button"
        onClick={() => setAbierta((v) => !v)}
        className="relative p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition"
        aria-label={sinLeer > 0 ? `Avisos: ${sinLeer} sin leer` : 'Avisos'}
        aria-expanded={abierta}
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1h6z" />
        </svg>
        {sinLeer > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center">
            {sinLeer > 99 ? '99+' : sinLeer}
          </span>
        )}
        {/* Un fallo de lectura se VE: no se muestra como «no hay avisos». */}
        {error && (
          <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-red-500"
            aria-label="no se pudieron cargar los avisos" />
        )}
      </button>

      {abierta && (
        // En celular va a lo ancho de la pantalla: colgada de la campana se salía por un lado.
        <div className="fixed inset-x-2 top-16 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-96 max-h-[70vh] overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-lg z-50">
          <div className="sticky top-0 bg-white px-4 py-2.5 border-b border-gray-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-800">Avisos</h3>
            {sinLeer > 0 && (
              <button
                type="button"
                onClick={() => { void marcarTodosLeidos() }}
                className="text-[11px] font-semibold text-brand-700 hover:text-brand-800 hover:underline"
              >
                Marcar todos leídos
              </button>
            )}
          </div>

          {error ? (
            <p className="px-4 py-6 text-sm text-red-700">
              No se pudieron cargar los avisos. Esto es un problema del canal, no
              una ausencia de avisos — vuelve a intentar o avisa a soporte.
            </p>
          ) : cargando ? (
            <p className="px-4 py-6 text-sm text-gray-500">Cargando avisos…</p>
          ) : avisos.length === 0 ? (
            <p className="px-4 py-6 text-sm text-gray-500">
              Sin avisos. Los plazos de licitación cercanos aparecen acá.
            </p>
          ) : (
            <>
              {avisos.map((a) => (
                <div key={a.id}>
                  <FilaAviso aviso={a} onAbrir={() => { void abrir(a) }}
                    desplegado={a.items.length > 0 ? desplegado === a.id : undefined} />
                  {desplegado === a.id && a.items.length > 0 && (
                    <ListaResumen items={a.items} onIr={irA} />
                  )}
                </div>
              ))}
              <p className="px-4 py-2.5 text-[10px] text-gray-400 border-t border-gray-100 leading-snug">
                Abrir un aviso no cierra el plazo. Un proceso sale del resumen al
                presentarlo o al descartar con motivo.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
