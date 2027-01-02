/**
 * Los procesos del histórico que se parecen a este, y cómo le fue a NEG.
 * El criterio de parecido vive en `utils/sigp/procesosParecidos.ts`.
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '../../../firebase/config'
import { procesosParecidos } from '../../../utils/sigp/procesosParecidos'
import type { Parecido, ProcesoComparable } from '../../../utils/sigp/procesosParecidos'
import { fmtNum } from '../../../utils/sigp/formato'

interface Props {
  id: string
  objeto: string
  entidad: { nombre: string }
}

const pct = (v: number | null) => v !== null ? `${fmtNum(v)} % del oficial` : 'sin dato'

function Fila({ p }: { p: Parecido }) {
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <p className="text-sm text-gray-800 line-clamp-2" title={p.objeto}>{p.objeto}</p>
      <p className="text-xs text-gray-500 mt-0.5">
        <Link to={`/licitaciones/${p.id}`} className="underline hover:no-underline">
          {p.numero_proceso || 'Ver proceso'}
        </Link>
        {' · '}{p.entidad || 'Entidad sin dato'}
        {p.misma_entidad && <span className="font-medium text-brand-700"> · la misma entidad</span>}
      </p>
      <p className="text-sm text-gray-700 mt-1">
        <span className="font-medium">{p.resultado}.</span>{' '}
        {p.porque ? `Por qué: ${p.porque}.` : 'No quedó anotado por qué.'}
      </p>
      <p className="text-sm text-gray-700">
        {p.resultado === 'Lo ganó NEG'
          // El adjudicatario es NEG: una sola cifra, no dos.
          ? `NEG ganó con: ${pct(p.pct_neg ?? p.pct_ganador)}.`
          : `${p.resultado === 'No se presentó'
            ? 'NEG no presentó oferta.'
            : `NEG se presentó con: ${pct(p.pct_neg)}.`} El adjudicatario ganó con: ${pct(p.pct_ganador)}.`}
      </p>
      <p className="text-xs text-gray-400 mt-0.5">Coincide en: {p.comunes.join(' · ')}</p>
    </li>
  )
}

export default function ProcesosParecidos({ id, objeto, entidad }: Props) {
  const [historico, setHistorico] = useState<ProcesoComparable[] | null>(null)
  const [fallo, setFallo] = useState(false)

  useEffect(() => {
    let vivo = true
    getDocs(query(
      collection(db, 'licitaciones'),
      where('estado', 'in', ['perdida', 'adjudicada', 'rechazada', 'descartada']),
    ))
      .then(s => {
        if (vivo) setHistorico(s.docs.map(d => ({ id: d.id, ...d.data() }) as ProcesoComparable))
      })
      .catch(() => { if (vivo) setFallo(true) })
    return () => { vivo = false }
  }, [])

  const lista = historico ? procesosParecidos({ id, objeto, entidad }, historico) : []

  return (
    <section className="bg-white border border-gray-300 rounded-lg p-4">
      <h2 className="text-sm font-semibold text-gray-800 mb-3">Procesos parecidos</h2>
      {fallo ? (
        <p className="text-sm text-gray-600">No se pudo leer el histórico. Recarga la página.</p>
      ) : !historico ? (
        <p className="text-sm text-gray-500">Buscando en el histórico…</p>
      ) : lista.length === 0 ? (
        <p className="text-sm text-gray-600">Ningún proceso del histórico se le parece lo suficiente.</p>
      ) : (
        <ul className="divide-y divide-gray-200">
          {lista.map(p => <Fila key={p.id} p={p} />)}
        </ul>
      )}
    </section>
  )
}
