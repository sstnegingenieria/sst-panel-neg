// Desglose de FACTURA de la preliquidación (02-dic-2026 — Fase 1 IVA/AIU).
//
// La modalidad es una elección OBLIGATORIA sin valor por defecto: hasta que
// el usuario la elige, los derivados se muestran «—» y el caller deshabilita
// el guardado. En `sin_iva` el valor único lo pinta el CALLER (`campoSinIva`)
// porque ahí vive la palanca de margen ↔ valor; en `iva_total`/`aiu` los
// componentes se digitan aquí (montos en pesos enteros) y el margen queda en
// solo lectura. Aviso NO bloqueante si el IVA ≠ 19 % de su base gravable con
// tolerancia de $1. Toda la matemática sale de desgloseFactura.ts.
//
// dic-2026 — RESPONSABLE DE IVA de la contraparte: lookup perezoso por
// identificación (`proveedores/{normalizarIdentificacion(contratista_documento)}`,
// decisión de Giovanny). Lectura PUNTUAL al abrir (getDoc, no onSnapshot);
// sin documento, sin doc o lectura fallida ⇒ desconocido (como antes, en
// silencio). Matriz en `politicaModalidadPorIva`: «No» preselecciona sin_iva
// (editable); «Sí» obliga a elegir entre iva_total y aiu, sin default.
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '../../../firebase/config'
import InputExpresion from '../cotizaciones/InputExpresion'
import { fmtMoney, fmtMoneyO, fmtNum } from '../../../utils/sigp/formato'
import {
  MODALIDADES_FACTURA, MODALIDAD_FACTURA_LABEL, CAMPOS_FACTURA, CAMPO_FACTURA_LABEL,
  derivarFactura, avisoIvaDe, TASA_IVA, politicaModalidadPorIva, idProveedorDeDocumento,
} from '../../../types/sigp/desgloseFactura'
import type { ModalidadFactura, ComponentesFactura, CampoFactura } from '../../../types/sigp/desgloseFactura'
import { responsableIvaDe } from '../../../types/sigp/proveedor'

interface ContraparteIva {
  /** true cuando terminó la lectura (con o sin resultado). */
  listo: boolean
  /** Se encontró un proveedor con esa identificación. */
  encontrado: boolean
  razonSocial?: string
  responsable?: boolean
}

/** Lookup puntual del proveedor homónimo del contratista (por identificación). */
function useContraparteIva(documento: string | null | undefined): ContraparteIva {
  const id = idProveedorDeDocumento(documento)
  const [estado, setEstado] = useState<ContraparteIva>({ listo: id === null, encontrado: false })
  useEffect(() => {
    let vivo = true
    if (!id) { setEstado({ listo: true, encontrado: false }); return }
    setEstado({ listo: false, encontrado: false })
    void (async () => {
      try {
        const s = await getDoc(doc(db, 'proveedores', id))
        if (!vivo) return
        if (!s.exists()) { setEstado({ listo: true, encontrado: false }); return }
        const d = s.data()
        setEstado({
          listo: true, encontrado: true,
          razonSocial: typeof d.razon_social === 'string' ? d.razon_social : undefined,
          responsable: responsableIvaDe(d),
        })
      } catch {
        if (vivo) setEstado({ listo: true, encontrado: false })   // degradación silenciosa
      }
    })()
    return () => { vivo = false }
  }, [id])
  return estado
}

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
  /** dic-2026 — documento (NIT/cédula) del contratista de la preliquidación:
   *  eslabón al `responsable_iva` del proveedor con la misma identificación. */
  contratistaDocumento?: string | null
}

export default function EditorDesgloseFactura({
  nombre, modalidad, onModalidad, componentes, onComponentes, anticipoPct, campoSinIva,
  contratistaDocumento,
}: Props) {
  const contraparte = useContraparteIva(contratistaDocumento)
  const politica = politicaModalidadPorIva(contraparte.listo ? contraparte.responsable : undefined)
  // Preselección (solo «No» y solo si aún NO hay elección — nunca pisa una
  // modalidad ya elegida o congelada). Una vez por documento.
  const preseleccionado = useRef<string | null>(null)
  const claveDoc = idProveedorDeDocumento(contratistaDocumento) ?? ''
  useEffect(() => {
    if (!contraparte.listo || !politica.preseleccion) return
    if (preseleccionado.current === claveDoc) return
    preseleccionado.current = claveDoc
    if (modalidad === undefined) onModalidad(politica.preseleccion)
  }, [contraparte.listo, politica.preseleccion, claveDoc]) // eslint-disable-line react-hooks/exhaustive-deps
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
          {MODALIDADES_FACTURA.map(m => {
            // «Sí» responsable: sin_iva no es elegible (salvo que YA esté
            // elegida — corrección de un registro previo: aviso, no bloqueo).
            const bloqueada = !politica.permitidas.includes(m) && modalidad !== m
            return (
              <label key={m} className={`inline-flex items-center gap-2 text-sm ${bloqueada ? 'text-gray-400 cursor-not-allowed' : 'text-gray-700 cursor-pointer'}`}>
                <input type="radio" name={nombre} value={m} checked={modalidad === m}
                  onChange={() => onModalidad(m)} disabled={bloqueada}
                  className="accent-brand-600" />
                {MODALIDAD_FACTURA_LABEL[m]}
              </label>
            )
          })}
        </div>
        {contraparte.listo && contraparte.encontrado && contraparte.responsable === false && (
          <p className="mt-1 text-xs text-gray-600" data-responsable-iva="no">
            Proveedor {contraparte.razonSocial ? `«${contraparte.razonSocial}» ` : ''}registrado como NO responsable de IVA
            — se preselecciona «Sin IVA» (puedes cambiarlo).
          </p>
        )}
        {contraparte.listo && contraparte.encontrado && contraparte.responsable === true && (
          <p className="mt-1 text-xs text-gray-600" data-responsable-iva="si">
            Proveedor {contraparte.razonSocial ? `«${contraparte.razonSocial}» ` : ''}registrado como RESPONSABLE de IVA
            — elige entre IVA sobre el total y AIU.
          </p>
        )}
        {contraparte.listo && contraparte.responsable === true && modalidad === 'sin_iva' && (
          <p className="mt-1 text-xs text-amber-700">
            ⚠ El proveedor está registrado como responsable de IVA y esta preliquidación dice «Sin IVA» — verifica la factura.
          </p>
        )}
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
