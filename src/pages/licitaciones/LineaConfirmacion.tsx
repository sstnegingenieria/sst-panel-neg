// Quién respondió «¿ya está en SECOP?», cuándo, y cómo echarse atrás.
import { TEXTO_PUBLICACION } from '../../utils/sigp/publicacionSecop'
import type { ConfirmacionSecop } from '../../utils/sigp/publicacionSecop'

export default function LineaConfirmacion({ respuesta, fecha, ocupado, onDeshacer }: {
  respuesta: Pick<ConfirmacionSecop, 'respuesta' | 'por_nombre' | 'via'>
  fecha: string
  ocupado?: boolean
  /** Solo se pasa cuando todavía hay duda que reabrir. */
  onDeshacer?: () => void
}) {
  if (respuesta.respuesta === 'no_aparece') return null
  const delBuscador = respuesta.via === 'buscador'
  return (
    <p className="text-xs text-gray-500">
      {respuesta.respuesta === 'deshecho'
        ? `${TEXTO_PUBLICACION.deshecho}: `
        : delBuscador ? 'Lo encontró el buscador, en el turno de ' : 'Confirmado en SECOP por '}
      {respuesta.por_nombre || 'un usuario'}{' · '}{fecha}
      {respuesta.respuesta === 'publicado' && !delBuscador && onDeshacer && (
        <button type="button" disabled={ocupado} onClick={onDeshacer}
          className="ml-2 text-brand-700 hover:underline disabled:opacity-40">
          {TEXTO_PUBLICACION.deshacer}
        </button>
      )}
    </p>
  )
}
