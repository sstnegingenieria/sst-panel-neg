// Desglose de FACTURA de la preliquidación (02-dic-2026 — Fase 1 IVA/AIU).
//
// La modalidad es una elección OBLIGATORIA sin valor por defecto: hasta que
// el usuario la elige, los derivados se muestran «—» y el caller deshabilita
// el guardado. En `sin_iva` el valor único lo pinta el CALLER (`campoSinIva`)
// porque ahí vive la palanca de margen ↔ valor; en `iva_total`/`aiu` los
// componentes se digitan aquí (montos en pesos enteros) y el margen queda en
// solo lectura. Aviso NO bloqueante si el IVA ≠ 19 % de su base gravable con
// tolerancia de $1. Toda la matemática sale de desgloseFactura.ts.
import type { ReactNode } from 'react'
import InputExpresion from '../cotizaciones/InputExpresion'
import { fmtMoney, fmtMoneyO, fmtNum } from '../../../utils/sigp/formato'
import {
  MODALIDADES_FACTURA, MODALIDAD_FACTURA_LABEL, CAMPOS_FACTURA, CAMPO_FACTURA_LABEL,
  derivarFactura, avisoIvaDe, TASA_IVA,
} from '../../../types/sigp/desgloseFactura'
import type { ModalidadFactura, ComponentesFactura, CampoFactura } from '../../../types/sigp/desgloseFactura'

interface Props {
  /** Nombre del grupo de radios (único por formulario). */
  nombre: string
  modalidad: ModalidadFactura | undefined
  onModalidad: (m: ModalidadFactura) => void
  componentes: ComponentesFactura
  onComponentes: (c: ComponentesFactura) => void
  /** % de anticipo vigente en el formulario (para mostrar el monto). */
  anticipoPct?: number
  /** Campo del valor único en sin_iva (lo pinta el caller con su palanca). */
  campoSinIva: ReactNode
}

export default function EditorDesgloseFactura({
  nombre, modalidad, onModalidad, componentes, onComponentes, anticipoPct, campoSinIva,
}: Props) {
  const d = derivarFactura(modalidad, componentes)
  const aviso = avisoIvaDe(modalidad, componentes)
  const anticipo = d.total_con_iva !== null && anticipoPct !== undefined && Number.isFinite(anticipoPct)
    ? d.total_con_iva * (anticipoPct / 100) : null
  const set = (k: CampoFactura, v: number) => onComponentes({ ...componentes, [k]: v })

  return (
    <div className="space-y-3 border border-gray-200 rounded-lg p-3">
      <fieldset>
        <legend className="text-xs font-semibold text-gray-600">
          ¿Cómo factura el contratista? <span className="text-red-500">*</span>
        </legend>
        <div className="mt-1.5 flex flex-col sm:flex-row sm:flex-wrap gap-x-4 gap-y-1.5">
          {MODALIDADES_FACTURA.map(m => (
            <label key={m} className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
              <input type="radio" name={nombre} value={m} checked={modalidad === m}
                onChange={() => onModalidad(m)}
                className="accent-brand-600" />
              {MODALIDAD_FACTURA_LABEL[m]}
            </label>
          ))}
        </div>
        {!modalidad && (
          <p className="mt-1 text-xs text-amber-700">Elige la modalidad de factura — es obligatoria y no tiene valor por defecto.</p>
        )}
      </fieldset>

      {modalidad === 'sin_iva' && campoSinIva}

      {modalidad && modalidad !== 'sin_iva' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {CAMPOS_FACTURA[modalidad].map(k => (
            <label key={k} className="block text-xs text-gray-600">
              {CAMPO_FACTURA_LABEL[k]}{k === 'iva' && modalidad === 'aiu' ? ' (sobre U)' : ''} <span className="text-red-500">*</span>
              <InputExpresion valor={componentes[k]} onValor={v => set(k, v)} enPesos
                className="mt-1 w-full px-2 py-1.5 border border-gray-300 rounded-lg text-sm font-mono text-right focus:outline-none focus:ring-2 focus:ring-brand-300" />
            </label>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
        <div><span className="text-gray-500 block">Base antes de IVA</span><span className="font-mono font-semibold" data-derivado="base_antes_iva">{fmtMoneyO(d.base_antes_iva)}</span></div>
        <div><span className="text-gray-500 block">IVA</span><span className="font-mono font-semibold" data-derivado="iva">{fmtMoneyO(d.iva)}</span></div>
        <div><span className="text-gray-500 block">Total con IVA</span><span className="font-mono font-semibold" data-derivado="total_con_iva">{fmtMoneyO(d.total_con_iva)}</span></div>
        <div>
          <span className="text-gray-500 block">Anticipo{anticipoPct !== undefined ? ` (${fmtNum(anticipoPct)} % del total)` : ''}</span>
          <span className="font-mono font-semibold" data-derivado="anticipo">{fmtMoneyO(anticipo)}</span>
        </div>
      </div>

      {aviso && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5" data-aviso="iva">
          ⚠ El IVA digitado ({fmtMoney(aviso.iva)}) no es el {fmtNum(TASA_IVA * 100)} % de su base gravable
          ({fmtMoney(aviso.base_gravable)} → esperado {fmtMoney(Math.round(aviso.esperado))}). No se bloquea
          — verifica la factura del contratista; queda constancia en el historial.
        </p>
      )}
      {modalidad && modalidad !== 'sin_iva' && (
        <p className="text-xs text-gray-500">
          El margen se calcula sobre la base antes de IVA y queda en solo lectura en esta modalidad.
        </p>
      )}
    </div>
  )
}
