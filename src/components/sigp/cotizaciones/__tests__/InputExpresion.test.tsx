// Montos en pesos enteros (01-dic-2026): los campos monetarios con `enPesos`
// redondean half-up al confirmar y MUESTRAN el valor redondeado antes de que
// el formulario guarde. Los campos sin la prop (cantidades, %, días) siguen
// con precisión completa — fijado aquí para que nadie lo "unifique" después.
import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import InputExpresion from '../InputExpresion'
import { redondearAPeso } from '../../../../utils/sigp/expresion'

const montar = (enPesos: boolean) => {
  const onValor = vi.fn()
  const r = render(<InputExpresion valor={undefined} onValor={onValor} {...(enPesos ? { enPesos: true } : {})} />)
  const input = r.container.querySelector('input')!
  return { onValor, input }
}

describe('redondearAPeso', () => {
  it('half-up a peso entero', () => {
    expect(redondearAPeso(8_160_183.5)).toBe(8_160_184)   // el caso real de la solicitud
    expect(redondearAPeso(8_160_183.49)).toBe(8_160_183)
    expect(redondearAPeso(2.5)).toBe(3)
    expect(redondearAPeso(100)).toBe(100)
  })
})

describe('InputExpresion enPesos', () => {
  it('la expresión del caso real (65% − girado) confirma REDONDEADA y visible: 8.160.183,5 → 8160184', () => {
    const { onValor, input } = montar(true)
    fireEvent.change(input, { target: { value: '20011370*0,65-4847207' } })
    fireEvent.blur(input)
    expect(onValor).toHaveBeenCalledWith(8_160_184)
    expect(input.value).toBe('8160184')   // el usuario VE el entero antes de guardar
  })

  it('sin enPesos (cantidades/porcentajes) la precisión completa se conserva', () => {
    const { onValor, input } = montar(false)
    fireEvent.change(input, { target: { value: '20011370*0,65-4847207' } })
    fireEvent.blur(input)
    expect(onValor).toHaveBeenCalledWith(8_160_183.5)
    expect(input.value).toBe('8160183,5')
  })

  it('onVivo también emite redondeado con enPesos (el preview coincide con lo que se guardará)', () => {
    const onValor = vi.fn()
    const onVivo = vi.fn()
    const r = render(<InputExpresion valor={undefined} onValor={onValor} onVivo={onVivo} enPesos />)
    const input = r.container.querySelector('input')!
    fireEvent.change(input, { target: { value: '5/2' } })
    expect(onVivo).toHaveBeenLastCalledWith(3)   // 2,5 → 3 (half-up), no 2,5
  })
})
