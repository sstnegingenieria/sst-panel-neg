// Lista de contactos de un proveedor (dic-2026 — caso Toxement: un asesor
// por ciudad). Convención de la casa (precedente clientes.contactos[], PR
// #25): el PREDETERMINADO es el índice 0 — sin flag booleano. «★ Hacer
// predeterminado» mueve el contacto al índice 0; el espejo `contacto` lo
// reescribe el guardado (payloadContactos), nunca esta UI.
import type { ContactoProveedor } from '../../../types/sigp/proveedor'
import { hacerPredeterminado, errorContacto } from '../../../types/sigp/proveedor'

interface Props {
  contactos: ContactoProveedor[]
  onChange: (c: ContactoProveedor[]) => void
}

const VACIO: ContactoProveedor = { nombre: '', telefono: '', correo: '', ciudad: '', cargo: '' }

const inputCls = 'w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300'

export default function ContactosProveedorEditor({ contactos, onChange }: Props) {
  const patch = (i: number, p: Partial<ContactoProveedor>) =>
    onChange(contactos.map((c, idx) => (idx === i ? { ...c, ...p } : c)))

  return (
    <div className="space-y-2" data-testid="contactos-proveedor">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-gray-700">Contactos</span>
        <button type="button" onClick={() => onChange([...contactos, { ...VACIO }])}
          className="text-xs px-2.5 py-1 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 font-medium">
          ＋ Añadir contacto
        </button>
      </div>
      {contactos.length === 0 && (
        <p className="text-xs text-gray-400">Sin contactos registrados.</p>
      )}
      {contactos.map((c, i) => {
        const error = errorContacto(c)
        return (
          <div key={i} className={`rounded-lg p-2.5 space-y-2 border ${i === 0 ? 'border-brand-300 bg-brand-50/40' : 'border-gray-200 bg-gray-50'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                {i === 0 ? '★ Predeterminado' : `Contacto ${i + 1}`}
              </span>
              <div className="flex items-center gap-1.5">
                {i > 0 && (
                  <button type="button" onClick={() => onChange(hacerPredeterminado(contactos, i))}
                    className="text-[11px] px-2 py-0.5 rounded border border-brand-300 text-brand-700 hover:bg-brand-50 font-medium">
                    ★ Hacer predeterminado
                  </button>
                )}
                <button type="button" onClick={() => onChange(contactos.filter((_, idx) => idx !== i))}
                  className="text-[11px] px-2 py-0.5 rounded border border-red-200 text-red-700 hover:bg-red-50 font-medium">
                  Eliminar
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block text-xs text-gray-600">Nombre <span className="text-red-500">*</span>
                <input aria-label={`Nombre del contacto ${i + 1}`} value={c.nombre} onChange={e => patch(i, { nombre: e.target.value })} className={inputCls} />
              </label>
              <label className="block text-xs text-gray-600">Ciudad o zona
                <input aria-label={`Ciudad del contacto ${i + 1}`} value={c.ciudad ?? ''} onChange={e => patch(i, { ciudad: e.target.value })} placeholder="Ej: Bogotá" className={inputCls} />
              </label>
              <label className="block text-xs text-gray-600">Teléfono
                <input aria-label={`Teléfono del contacto ${i + 1}`} value={c.telefono} onChange={e => patch(i, { telefono: e.target.value })} className={inputCls} />
              </label>
              <label className="block text-xs text-gray-600">Correo
                <input aria-label={`Correo del contacto ${i + 1}`} type="email" value={c.correo} onChange={e => patch(i, { correo: e.target.value })} className={inputCls} />
              </label>
              <label className="block text-xs text-gray-600 sm:col-span-2">Cargo
                <input aria-label={`Cargo del contacto ${i + 1}`} value={c.cargo ?? ''} onChange={e => patch(i, { cargo: e.target.value })} placeholder="Opcional" className={inputCls} />
              </label>
            </div>
            {error && <p className="text-xs text-red-600">{error}</p>}
          </div>
        )
      })}
    </div>
  )
}
