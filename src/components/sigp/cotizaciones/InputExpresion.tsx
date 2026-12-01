import { useState, useEffect } from 'react'
import { evaluarExpresion, numeroATexto, redondearAPeso } from '../../../utils/sigp/expresion'

interface InputExpresionProps {
  valor: number | undefined
  onValor: (n: number) => void
  /** Campo MONETARIO (01-dic-2026): el resultado se redondea a PESO ENTERO
   *  (half-up) al confirmar — el campo muestra el valor ya redondeado antes
   *  de que el formulario guarde, y `onValor` recibe el entero. `onVivo`
   *  también emite redondeado para que el preview coincida con lo que se
   *  guardará. Las cantidades/porcentajes/días NO llevan esta prop. */
  enPesos?: boolean
  /** Si se define, confirmar el campo VACÍO limpia el valor (en vez de
   *  restaurar el anterior) — p. ej. quitar el costo interno de un ítem. */
  onVacio?: () => void
  /** OPCIONAL (F1.5, aditivo — los consumidores existentes no cambian):
   *  emite el valor evaluado EN CADA TECLA (null si el texto no evalúa
   *  todavía). Para previews en vivo — p. ej. el despeje de cantidad de la
   *  línea negociada mientras se teclea el valor acordado. El contrato de
   *  confirmación (blur/Enter → onValor) queda intacto. */
  onVivo?: (n: number | null) => void
  autoFocus?: boolean
  className?: string
  placeholder?: string
  titulo?: string
}

/**
 * Input numérico con expresiones (F1.5 punto 1): acepta "20.23*5", "1/54",
 * "(15+3)*2" y las evalúa al confirmar (blur o Enter).
 * - Válida → guarda el número con precisión completa (el display de 2 decimales
 *   es del punto 4, en solo-lectura).
 * - Inválida → borde rojo con el motivo en el title, NO persiste, conserva el
 *   texto para corregir.
 * - Vacía → sin cambio (restaura el valor previo).
 * En reposo muestra el valor con precisión completa (coma decimal, sin miles)
 * para que confirmar sin editar jamás recorte el dato.
 */
export default function InputExpresion({ valor, onValor, onVacio, onVivo, autoFocus, className = '', placeholder, titulo, enPesos }: InputExpresionProps) {
  const [texto, setTexto] = useState(() => numeroATexto(valor))
  const [editando, setEditando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Cambios externos (goal-seek, recargas) se reflejan si no se está editando.
  useEffect(() => {
    if (!editando) setTexto(numeroATexto(valor))
  }, [valor, editando])

  const confirmar = () => {
    const r = evaluarExpresion(texto)
    if (r === null) {                 // vacío → sin cambio (o limpiar, si onVacio existe)
      setError(null)
      setEditando(false)
      if (onVacio) { setTexto(''); onVacio() }
      else setTexto(numeroATexto(valor))
      return
    }
    if ('error' in r) {               // inválida → no persistir, conservar texto
      setError(r.error)
      return
    }
    setError(null)
    setEditando(false)
    const v = enPesos ? redondearAPeso(r.valor) : r.valor
    setTexto(numeroATexto(v))
    onValor(v)
  }

  return (
    <input
      inputMode="decimal"
      value={texto}
      placeholder={placeholder}
      autoFocus={autoFocus}
      title={error ?? titulo ?? 'Acepta expresiones: 20.23*5 · 1/54 · (15+3)*2'}
      onFocus={() => setEditando(true)}
      onChange={e => {
        setTexto(e.target.value)
        if (error) setError(null)
        if (onVivo) {
          const r = evaluarExpresion(e.target.value)
          onVivo(r !== null && !('error' in r) ? (enPesos ? redondearAPeso(r.valor) : r.valor) : null)
        }
      }}
      onBlur={confirmar}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      className={`${className} ${error ? 'border-red-400 bg-red-50' : ''}`}
    />
  )
}
