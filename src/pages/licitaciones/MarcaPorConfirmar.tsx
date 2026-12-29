// La duda de «¿ya lo publicaron?» y las dos respuestas de un clic.
import { toast } from '../../components/shared/Toast'
import { TEXTO_PUBLICACION } from '../../utils/sigp/publicacionSecop'
import type { RespuestaSecop } from '../../utils/sigp/publicacionSecop'

export default function MarcaPorConfirmar({ numero, ocupado, onResponder }: {
  numero: string
  ocupado?: boolean
  /** Sin él, quien mira ve la marca pero no responde. */
  onResponder?: (r: RespuestaSecop) => void
}) {
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(numero)
      toast('Número copiado')
    } catch {
      toast('No se pudo copiar: selecciónalo a mano', 'error')
    }
  }
  const boton = 'px-2 py-0.5 rounded border border-amber-300 bg-white text-amber-900 '
    + 'hover:bg-amber-100 disabled:opacity-40'
  return (
    <div className="mt-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px]
      text-amber-900 flex flex-wrap items-center gap-2">
      <span>
        {TEXTO_PUBLICACION.por_confirmar}{' '}
        <span className="font-mono select-all">{numero}</span>
      </span>
      <button type="button" className={boton} onClick={copiar}>
        {TEXTO_PUBLICACION.copiar}
      </button>
      {onResponder && (
        <span className="flex gap-2 ml-auto">
          <button type="button" className={boton} disabled={ocupado}
            onClick={() => onResponder('publicado')}>{TEXTO_PUBLICACION.ya_esta}</button>
          <button type="button" className={boton} disabled={ocupado}
            onClick={() => onResponder('no_aparece')}>{TEXTO_PUBLICACION.no_aparece}</button>
        </span>
      )}
    </div>
  )
}
