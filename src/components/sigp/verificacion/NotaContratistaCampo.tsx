import { AVISO_SIN_DATOS_PERSONALES, MAX_OBSERVACION_CONTRATISTA } from '../../../types/sigp/verificacionSst'

/** Caja del texto que SÍ lee el contratista, con su aviso siempre visible. */
export default function NotaContratistaCampo({ valor, onChange, obligatoria = false }: {
  valor: string
  onChange: (v: string) => void
  obligatoria?: boolean
}) {
  return (
    <div className="space-y-1">
      <label className="block text-sm font-medium text-gray-700">
        Observación para el contratista (él la leerá){' '}
        {obligatoria
          ? <span className="text-red-500">*</span>
          : <span className="font-normal text-gray-500">(opcional)</span>}
        <textarea value={valor} maxLength={MAX_OBSERVACION_CONTRATISTA} rows={3}
          onChange={e => onChange(e.target.value)}
          className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-normal focus:outline-none focus:ring-2 focus:ring-brand-300" />
      </label>
      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
        {AVISO_SIN_DATOS_PERSONALES}.
      </p>
      <p className="text-[11px] text-gray-400">{valor.length}/{MAX_OBSERVACION_CONTRATISTA}</p>
      {obligatoria && !valor.trim() && (
        <p className="text-xs text-red-600">La observación para el contratista es obligatoria.</p>
      )}
    </div>
  )
}
