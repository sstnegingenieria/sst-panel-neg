// Liquidación del contratista (Administrativa · Bloque 3b) — la acción de
// cierre de Gerencia Administrativa: concilia lo pactado (mano de obra) con
// la realidad (compras/reembolsos + ajustes de ejecución) y registra la
// liquidación. Solo para proyectos en `pagado_cliente` CON gate SST 'al_dia'
// (la regla de Firestore lo exige vía get(verificaciones_sst) — aquí además
// se muestra y se deshabilita). El SIGP registra — no ejecuta dinero.
import { LEYENDA_AVAL_FISICO, esAvalFisico, resumenCustodiaFisica } from '../../types/sigp/avalFisico'
import { useState, useMemo } from 'react'
import { doc, updateDoc, arrayUnion, Timestamp } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { useAuth } from '../../contexts/AuthContext'
import { toast } from '../shared/Toast'
import Modal from '../shared/Modal'
import InputExpresion from '../sigp/cotizaciones/InputExpresion'
import { fmtMoney } from '../../utils/sigp/formato'
import { totalConIvaDe } from '../../types/sigp/desgloseFactura'
import {
  anticipoValorDe, totalComprasReembolsos, totalContratistaFinal,
  saldoFinalLiquidacion, totalRetenciones, esAjusteEnEjecucion,
  origenDiferenciaLiquidacion,
  estadoSstGate, sstGateAlDia, SST_GATE_LABEL, SST_GATE_COLOR,
} from '../../types/sigp/proyecto'
import type { Proyecto, RetencionLiquidacion, LiquidacionProyecto } from '../../types/sigp/proyecto'
import { anticipoTotalDe, hayAnticipoGirado } from '../../types/sigp/asignacion'
import type { VerificacionSst } from '../../types/sigp/verificacionSst'

interface Props {
  proyecto: Proyecto
  /** Proyección del gate SST (puede no existir aún). */
  verificacion?: VerificacionSst
  onClose: () => void
  /** Recarga de la bandeja tras liquidar. */
  onDone: () => Promise<void> | void
}

export default function LiquidacionModal({ proyecto, verificacion, onClose, onDone }: Props) {
  const { user } = useAuth()
  const pre = proyecto.preliquidacion
  const compras = proyecto.compras_reembolsos ?? []
  const [retenciones, setRetenciones] = useState<RetencionLiquidacion[]>([])
  const [retConcepto, setRetConcepto] = useState('')
  const [retValor, setRetValor] = useState<number | undefined>(undefined)
  const [observaciones, setObservaciones] = useState('')
  const [aplicando, setAplicando] = useState(false)
  // Liquidación ANTICIPADA (desde facturado, cliente sin pagar): exige
  // justificación + constancia del acuerdo con Gerencia de Proyectos.
  const anticipada = proyecto.estado === 'facturado'
  const [justificacion, setJustificacion] = useState('')
  const [acuerdoCon, setAcuerdoCon] = useState('')
  const [acuerdoFecha, setAcuerdoFecha] = useState(new Date().toISOString().slice(0, 10))
  const anticipadaCompleta = !anticipada || (!!justificacion.trim() && !!acuerdoCon.trim() && !!acuerdoFecha)

  const gate = estadoSstGate(verificacion ?? {})
  const gateOk = sstGateAlDia(verificacion ?? {})

  // 02-dic: lo RECONOCIDO por la mano de obra = TOTAL CON IVA del desglose
  // de factura (sin_iva/históricos: valor_contratista, idéntico a antes).
  // Sin desglose derivable no se liquida (espejo de patchLiquidarAsignacion).
  const reconocido = pre ? totalConIvaDe(pre) : null
  const manoObra = reconocido ?? 0
  // 28-oct (anticipos múltiples): Σ de giros vivos — espejo exacto del
  // builder patchLiquidarAsignacion.
  const anticipoGirado = pre ? (hayAnticipoGirado(pre) ? anticipoTotalDe(pre) : (anticipoValorDe(pre) ?? 0)) : 0
  const totalFinal = totalContratistaFinal(manoObra, compras)
  const diferencia = totalComprasReembolsos(compras)
  const saldoFinal = saldoFinalLiquidacion(totalFinal, anticipoGirado, retenciones)
  // Ajustes de ejecución pendientes de reconocer (motivos, del historial)
  const ajustes = useMemo(
    () => (pre?.ajuste_pendiente_liquidacion
      ? (proyecto.historial ?? []).map(h => h.motivo ?? '').filter(esAjusteEnEjecucion)
      : []),
    [proyecto.historial, pre?.ajuste_pendiente_liquidacion],
  )
  const esIgual = diferencia === 0 && !pre?.ajuste_pendiente_liquidacion

  // ⛔ 17-sep (arreglo #1 del barrido post-P2-2): este modal es SOLO-LEGACY.
  // En un proyecto migrado los campos económicos del padre no existen (la
  // migración los borró) y el modal conciliaba en $0 con el botón muerto —
  // la bandeja ya enlaza a la ficha; esto es defensa en profundidad.
  // (Después de todos los hooks — regla de hooks intacta.)
  if (proyecto.resumen_asignaciones) {
    return (
      <Modal isOpen title={`Liquidación — ${proyecto.consecutivo}`} onClose={onClose} size="md"
        actions={[{ label: 'Cerrar', onClick: onClose, variant: 'secondary' }]}>
        <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
          ⚠ Este proyecto opera con asignaciones múltiples: la liquidación se hace
          <strong> por asignación</strong> desde la ficha del proyecto (sección
          "Contratistas y cobertura del alcance"). Este formulario solo aplica a
          proyectos del modelo anterior.
        </p>
      </Modal>
    )
  }

  const agregarRetencion = () => {
    if (!retConcepto.trim() || !retValor || retValor <= 0) return
    setRetenciones(r => [...r, { concepto: retConcepto.trim(), valor: retValor }])
    setRetConcepto(''); setRetValor(undefined)
  }

  const liquidar = async () => {
    if (!pre || reconocido === null || !gateOk || !anticipadaCompleta) return
    if (!window.confirm(
      `Liquidar al contratista por ${fmtMoney(totalFinal)} (saldo a pagar: ${fmtMoney(saldoFinal)}).\n\n` +
      (esIgual ? 'Liquidación IGUAL a la preliquidación.' : `Diferencia vs. preliquidación: ${fmtMoney(diferencia)} (compras/reembolsos).`) +
      (anticipada ? '\n\n⚠ LIQUIDACIÓN ANTICIPADA: el cliente AÚN NO PAGA. El cobro queda pendiente y el proyecto no se podrá cerrar hasta registrarlo.' : '') +
      '\n\n¿Confirmar? El proyecto pasa a "Liquidado con el contratista".')) return
    setAplicando(true)
    try {
      const ahora = Timestamp.now()
      const liquidacion: LiquidacionProyecto = {
        ...(anticipada ? {
          liquidacion_anticipada: true,
          justificacion_anticipada: justificacion.trim(),
          acuerdo_con: acuerdoCon.trim(),
          acuerdo_fecha: Timestamp.fromDate(new Date(acuerdoFecha + 'T12:00:00')),
        } : {}),
        mano_obra: manoObra,
        compras_reembolsos: compras,
        ajustes_reconocidos: ajustes,
        retenciones,
        total_final: totalFinal,
        diferencia,
        es_igual: esIgual,
        anticipo_girado: anticipoGirado,
        saldo_final: saldoFinal,
        liquidada_por: user?.uid ?? '',
        fecha: ahora,
        ...(observaciones.trim() ? { observaciones: observaciones.trim() } : {}),
      }
      // Reconciliación: el flag "pendiente de reconocer" se retira — los
      // ajustes quedan RECONOCIDOS dentro de la liquidación (snapshot arriba).
      const { ajuste_pendiente_liquidacion: _flag, ...preReconciliada } = pre
      await updateDoc(doc(db, 'proyectos', proyecto.id), {
        liquidacion,
        preliquidacion: preReconciliada,
        estado: 'liquidado_contratista',
        fecha_actualizacion: ahora,
        historial: arrayUnion({
          de: proyecto.estado, a: 'liquidado_contratista', por: user?.uid ?? '', ...(user?.nombre ? { por_nombre: user.nombre } : {}), fecha: ahora,
          motivo: (anticipada
            ? `Liquidación ANTICIPADA del contratista (cliente sin pagar — acuerdo con ${acuerdoCon.trim()} el ${acuerdoFecha}; justificación: ${justificacion.trim()}) — `
            : 'Liquidación del contratista — ') +
            `mano de obra ${fmtMoney(manoObra)} + compras/reembolsos ${fmtMoney(diferencia)} = total ${fmtMoney(totalFinal)} · anticipo girado ${fmtMoney(anticipoGirado)}` +
            (retenciones.length ? ` · retenciones ${fmtMoney(totalRetenciones(retenciones))}` : '') +
            ` · SALDO ${fmtMoney(saldoFinal)} · ` +
            (esIgual ? 'IGUAL a la preliquidación' : `diferencia ${fmtMoney(diferencia)} por compras/reembolsos`) +
            (ajustes.length ? ` · reconcilia ${ajustes.length} ajuste(s) de ejecución (flag retirado)` : '') +
            ' · gate SST al día',
        }),
      })
      toast('Liquidación registrada — proyecto liquidado con el contratista')
      onClose()
      await onDone()
    } catch {
      toast('Error al liquidar (verifica el gate SST y tu rol)', 'error')
    } finally { setAplicando(false) }
  }

  const filaNum = (k: string, v: string, cls = 'text-gray-700') => (
    <div className="flex items-center justify-between text-sm py-1">
      <span className="text-gray-500">{k}</span>
      <span className={`font-mono font-semibold ${cls}`}>{v}</span>
    </div>
  )

  return (
    <Modal isOpen title={`Liquidación ${anticipada ? 'ANTICIPADA ' : ''}— ${proyecto.consecutivo}`} onClose={onClose} size="lg"
      actions={[
        { label: 'Cancelar', onClick: onClose, variant: 'secondary' },
        {
          label: aplicando ? 'Liquidando…'
            : !gateOk ? 'Bloqueada por el gate SST'
            : !anticipadaCompleta ? 'Falta justificación del acuerdo'
            : reconocido === null ? 'Desglose de factura incompleto'
            : `Liquidar${anticipada ? ' ANTICIPADO' : ''} (saldo ${fmtMoney(saldoFinal)})`,
          onClick: liquidar, variant: 'primary', loading: aplicando,
        },
      ]}>
      <div className="space-y-4">
        {/* Gate SST */}
        <div className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${gateOk ? 'bg-emerald-50' : 'bg-red-50'}`}>
          <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${SST_GATE_COLOR[gate]}`}
            title={verificacion?.sst_gate?.observacion}>
            {SST_GATE_LABEL[gate]}
          </span>
          {esAvalFisico(verificacion?.sst_gate) && (
            <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700 border border-gray-300"
              title={verificacion?.sst_gate?.fisico ? resumenCustodiaFisica(verificacion.sst_gate.fisico) : undefined}>
              📄 físico
            </span>
          )}
          <span className={gateOk ? 'text-emerald-800' : 'text-red-700'}>
            {gateOk
              ? (esAvalFisico(verificacion?.sst_gate)
                  ? `Gestión Integral avaló con formatos físicos — ${LEYENDA_AVAL_FISICO} — liquidación habilitada.`
                  : 'SST verificó al contratista — liquidación habilitada.')
              : 'Sin el aval de SST no se puede liquidar (la regla también lo impide).'}
          </span>
        </div>
        {!gateOk && verificacion?.sst_gate?.observacion && (
          <p className="text-xs text-red-700 bg-red-50 rounded px-2 py-1.5">Novedad SST: {verificacion.sst_gate.observacion}</p>
        )}

        {/* ANTICIPADA: el cliente no ha pagado — acuerdo obligatorio */}
        {anticipada && (
          <div className="border border-amber-300 bg-amber-50/60 rounded-lg p-3 space-y-2">
            <p className="text-xs font-semibold text-amber-800">
              ⚠ Liquidación ANTICIPADA — el cliente aún no paga. Requiere el acuerdo entre
              Gerencia de Proyectos y Administrativa; el cobro queda pendiente y el proyecto
              NO se podrá cerrar hasta registrarlo.
            </p>
            <label className="block text-xs text-gray-600">
              Justificación del acuerdo <span className="text-red-500">*</span>
              <textarea value={justificacion} onChange={e => setJustificacion(e.target.value)} rows={2}
                placeholder="Ej: el cliente confirmó el pago para el 15-ago; el contratista requiere el saldo para nómina…"
                className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
            <div className="grid sm:grid-cols-2 gap-2">
              <label className="block text-xs text-gray-600">
                Acuerdo con (Gerencia de Proyectos) <span className="text-red-500">*</span>
                <input value={acuerdoCon} onChange={e => setAcuerdoCon(e.target.value)}
                  placeholder="Ej: director de proyectos"
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
              </label>
              <label className="block text-xs text-gray-600">
                Fecha del acuerdo <span className="text-red-500">*</span>
                <input type="date" value={acuerdoFecha} onChange={e => setAcuerdoFecha(e.target.value)}
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
              </label>
            </div>
            {!anticipadaCompleta && <p className="text-xs text-red-600">Justificación, con quién y fecha del acuerdo son obligatorios.</p>}
          </div>
        )}

        {/* Conciliación */}
        <div className="border border-gray-200 rounded-lg px-3 py-2">
          {filaNum('Mano de obra (preliquidación)', reconocido === null ? '—' : fmtMoney(manoObra))}
          {compras.map((c, i) => (
            <div key={i} className="flex items-center justify-between text-sm py-1">
              <span className="text-gray-500 truncate pr-2">Compra/reembolso — {c.concepto}</span>
              <span className="font-mono font-semibold text-gray-700 shrink-0">{fmtMoney(c.valor)}</span>
            </div>
          ))}
          <div className="border-t border-gray-200 mt-1 pt-1">
            {filaNum('TOTAL CONTRATISTA FINAL', fmtMoney(totalFinal), 'text-gray-900')}
          </div>
          {filaNum('Anticipo girado', `− ${fmtMoney(anticipoGirado)}`)}
          {retenciones.map((r, i) => (
            <div key={i} className="flex items-center justify-between text-sm py-1">
              <span className="text-gray-500">Retención — {r.concepto}
                <button onClick={() => setRetenciones(rs => rs.filter((_, j) => j !== i))}
                  className="ml-2 text-red-500 hover:underline text-xs">quitar</button>
              </span>
              <span className="font-mono font-semibold text-gray-700">− {fmtMoney(r.valor)}</span>
            </div>
          ))}
          <div className="border-t border-gray-200 mt-1 pt-1">
            {filaNum('SALDO A PAGAR', fmtMoney(saldoFinal), saldoFinal < 0 ? 'text-red-600' : 'text-brand-700')}
          </div>
          {saldoFinal < 0 && (
            <p className="text-xs text-red-600 mt-1">⚠ Sobre-giro: el anticipo supera el total final — se pagó de más {fmtMoney(Math.abs(saldoFinal))}.</p>
          )}
        </div>

        {/* Sello / diferencia — atribuye el origen (compras, ajustes o ambos) */}
        <p className={`text-xs rounded px-2 py-1.5 ${esIgual ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
          {(() => {
            switch (origenDiferenciaLiquidacion(diferencia, ajustes.length)) {
              case 'igual': return '✓ Liquidación IGUAL a la preliquidación (sin compras ni ajustes).'
              case 'compras': return `Δ Diferencia vs. la preliquidación: +${fmtMoney(diferencia)} por compras/reembolsos.`
              case 'ajustes': return 'Δ Mano de obra ajustada en ejecución (detalle abajo) — sin compras/reembolsos.'
              case 'compras_y_ajustes': return `Δ Diferencia: +${fmtMoney(diferencia)} por compras/reembolsos · además mano de obra ajustada en ejecución (detalle abajo).`
            }
          })()}
        </p>

        {/* Ajustes de ejecución a reconciliar */}
        {ajustes.length > 0 && (
          <div className="text-xs bg-amber-50 rounded px-2 py-1.5 space-y-1">
            <p className="font-semibold text-amber-800">Ajustes de ejecución pendientes de reconocer (quedan reconciliados al liquidar):</p>
            {ajustes.map((a, i) => <p key={i} className="text-amber-800/90">• {a}</p>)}
          </div>
        )}

        {/* Costo ejecutado (informativo) */}
        {pre?.costo_ejecutado !== undefined && (
          <p className="text-xs text-gray-500">Costo ejecutado real (informativo): <span className="font-mono">{fmtMoney(pre.costo_ejecutado)}</span></p>
        )}

        {/* Retenciones — estructura moldeable (tipos por definir con el área) */}
        <div className="border border-gray-200 rounded-lg p-3 space-y-2">
          <p className="text-xs font-semibold text-gray-600">Retenciones (opcional — los tipos se definen con el área; por ahora concepto libre)</p>
          <div className="flex gap-2">
            <input value={retConcepto} onChange={e => setRetConcepto(e.target.value)} placeholder="Concepto"
              className="flex-1 px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
            <InputExpresion valor={retValor} onValor={setRetValor} enPesos
              className="w-32 px-2 py-1.5 border border-gray-300 rounded-lg text-sm font-mono text-right focus:outline-none focus:ring-2 focus:ring-brand-300" />
            <button onClick={agregarRetencion} disabled={!retConcepto.trim() || !retValor || retValor <= 0}
              className="text-xs px-3 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 disabled:opacity-40">＋</button>
          </div>
        </div>

        <label className="block text-xs text-gray-500">
          Observaciones (salen en el documento)
          <textarea value={observaciones} onChange={e => setObservaciones(e.target.value)} rows={2}
            className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
        </label>
      </div>
    </Modal>
  )
}
