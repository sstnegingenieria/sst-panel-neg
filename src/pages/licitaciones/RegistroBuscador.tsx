// REGISTRO DEL BUSCADOR — qué entró en cada turno y qué dejó fuera el filtro.
//
// Es de solo lectura, salvo un acto de gerencia: deshacer un turno completo.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { useAuth } from '../../contexts/AuthContext'
import { toast } from '../../components/shared/Toast'
import Modal from '../../components/shared/Modal'
import { useLicitaciones } from '../../hooks/sigp/useLicitaciones'
import { COL_TURNOS, deshacerTurno, intacto } from '../../utils/sigp/entregaSabueso'
import { diaEnBogota } from '../../utils/sigp/calendarioColombia'
import { fechaEnPalabras } from '../../utils/sigp/bandejaLicitaciones'

interface Excluida {
  entidad?: string
  referencia?: string
  objeto?: string
  cuantia_cop?: number | null
  url_ficha?: string | null
  motivo?: string
}

interface Registro {
  turno_id: string
  creado_en?: { toDate?: () => Date } | null
  leidos?: number
  manual?: boolean
  falla?: string | null
  excluidas?: Excluida[]
}

/** Cuántos turnos se listan. Son dos al día como mucho. */
const TOPE = 60

const fmt = (n: number) => n.toLocaleString('es-CO')

export default function RegistroBuscador() {
  const { user } = useAuth()
  const { licitaciones, cargada, recargar } = useLicitaciones(true)
  const [registros, setRegistros] = useState<Registro[] | null>(null)
  const [sinRegistro, setSinRegistro] = useState(false)
  const [porDeshacer, setPorDeshacer] = useState<string | null>(null)
  const [deshaciendo, setDeshaciendo] = useState(false)

  const leer = useCallback(async () => {
    try {
      const s = await getDocs(
        query(collection(db, COL_TURNOS), orderBy('creado_en', 'desc'), limit(TOPE)))
      setRegistros(s.docs.map(d => d.data() as Registro))
    } catch {
      setSinRegistro(true)
      setRegistros([])
    }
  }, [])
  useEffect(() => { void leer() }, [leer])

  // Los turnos salen de dos lados: el registro y la marca de cada proceso. Sin
  // registro, lo creado se sigue viendo y se puede deshacer.
  const turnos = useMemo(() => {
    const porId = new Map<string, {
      id: string, cuando: Date | null, registro: Registro | null,
      creados: typeof licitaciones,
    }>()
    for (const r of registros ?? []) {
      porId.set(r.turno_id, {
        id: r.turno_id, cuando: r.creado_en?.toDate?.() ?? null, registro: r, creados: [],
      })
    }
    for (const l of licitaciones) {
      const id = l.puerta?.turno_id
      if (!id) continue
      const t = porId.get(id)
        ?? { id, cuando: l.creado_en?.toDate?.() ?? null, registro: null, creados: [] }
      t.creados.push(l)
      porId.set(id, t)
    }
    return [...porId.values()]
      .sort((a, b) => (b.cuando?.getTime() ?? 0) - (a.cuando?.getTime() ?? 0))
      .slice(0, TOPE)
  }, [registros, licitaciones])

  const deshacer = async () => {
    if (porDeshacer === null || !user?.uid) return
    setDeshaciendo(true)
    try {
      const r = await deshacerTurno(db, porDeshacer, { uid: user.uid })
      const partes = [`${r.retirados} retirados`]
      if (r.conservados > 0) partes.push(`${r.conservados} se quedan porque ya se tocaron`)
      if (r.fechas_devueltas > 0) partes.push(`${r.fechas_devueltas} plazos devueltos`)
      if (r.fallidos > 0) partes.push(`${r.fallidos} no se pudieron`)
      toast(partes.join(' · '), r.fallidos > 0 ? 'error' : undefined)
      await recargar()
    } catch {
      toast('No se pudo deshacer el turno', 'error')
    }
    setDeshaciendo(false)
    setPorDeshacer(null)
  }

  const cuando = (d: Date | null) => {
    if (!d) return 'sin fecha'
    const dia = diaEnBogota(d.toISOString())
    const hora = d.toLocaleTimeString('es-CO', {
      hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota',
    })
    return `${dia ? fechaEnPalabras(dia) : ''}, ${hora}`
  }

  return (
    <div className="space-y-4 max-w-5xl">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-gray-900">
            Registro del buscador
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Qué entró en cada turno y qué dejó fuera el filtro.
          </p>
        </div>
        <Link to="/licitaciones" className="text-sm text-brand-700 hover:underline shrink-0">
          ← Bandeja
        </Link>
      </header>

      {sinRegistro && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
          No se pudo leer el registro de turnos: lo excluido no se ve. Lo creado sí.
        </p>
      )}
      {(!cargada || registros === null) && <p className="text-sm text-gray-500">Leyendo…</p>}
      {cargada && registros !== null && turnos.length === 0 && (
        <p className="text-sm text-gray-600">Todavía no hay turnos guardados.</p>
      )}

      {turnos.map(t => {
        const excluidas = t.registro?.excluidas ?? []
        const vivos = t.creados.filter(l => !l.puerta?.deshecho)
        const porRetirar = vivos.filter(intacto).length
        return (
          <section key={t.id} className="bg-white border rounded-lg p-4 text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="font-semibold text-gray-900">{cuando(t.cuando)}</h2>
              <span className="text-gray-600">
                {t.registro?.leidos != null && `${fmt(t.registro.leidos)} leídos · `}
                {fmt(t.creados.length)} creados
                {t.registro && ` · ${fmt(excluidas.length)} excluidos`}
                {t.registro?.manual && ' · enviado a mano'}
                {t.registro?.falla && ` · se detuvo: ${t.registro.falla}`}
              </span>
              {porRetirar > 0 && (
                <button type="button" onClick={() => setPorDeshacer(t.id)}
                  className="ml-auto text-xs text-gray-600 underline hover:text-red-700">
                  Deshacer este turno
                </button>
              )}
            </div>
            {t.creados.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-gray-700">Creados</summary>
                <ul className="mt-1 space-y-1">
                  {t.creados.map(l => (
                    <li key={l.id} className="text-xs text-gray-600">
                      <Link to={`/licitaciones/${l.id}`} className="text-brand-700 hover:underline">
                        {l.numero_proceso}
                      </Link>
                      {' · '}{l.entidad?.nombre}
                      {l.puerta?.por_verificar && ' · por verificar'}
                      {l.puerta?.deshecho && ' · deshecho'}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {excluidas.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-gray-700">Excluidos</summary>
                <ul className="mt-1 divide-y">
                  {excluidas.map((x, i) => (
                    <li key={i} className="py-1.5 text-xs">
                      <p className="font-medium text-gray-900">
                        {x.entidad || '(sin entidad)'}
                        <span className="font-normal text-gray-500"> · {x.referencia}
                          {x.cuantia_cop != null && ` · $${fmt(x.cuantia_cop)}`}</span>
                      </p>
                      <p className="text-gray-700">{x.objeto}</p>
                      <p className="text-gray-500">
                        {x.motivo}
                        {x.url_ficha && x.url_ficha.startsWith('https://community.secop.gov.co/') && (
                          <a href={x.url_ficha} target="_blank" rel="noopener noreferrer"
                            className="ml-2 text-brand-700 hover:underline">
                            ficha en SECOP ↗
                          </a>
                        )}
                      </p>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )
      })}

      {porDeshacer !== null && (
        <Modal isOpen title="Deshacer el turno" onClose={() => setPorDeshacer(null)}>
          <p className="text-sm text-gray-700">
            Lo que este turno creó y nadie ha tocado pasa a Descartadas, y los plazos que
            movió vuelven atrás. Nada se borra: cada proceso se puede reabrir desde su ficha.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setPorDeshacer(null)}
              className="px-3 py-1.5 rounded border border-gray-300 text-sm text-gray-700">
              Cancelar
            </button>
            <button type="button" onClick={() => void deshacer()} disabled={deshaciendo}
              className="px-3 py-1.5 rounded bg-brand-600 text-white text-sm font-medium
                disabled:opacity-50">
              {deshaciendo ? 'Deshaciendo…' : 'Deshacer'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
