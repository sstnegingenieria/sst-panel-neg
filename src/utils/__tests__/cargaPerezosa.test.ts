// Manejo central del fallo de chunk perezoso tras un deploy (01-dic-2026,
// caso real PRY-2026-059): el aviso accionable sale UNA vez, jamás recarga
// solo, y los errores que no son de chunk siguen su camino de siempre.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  esFalloDeChunk, importarModulo, ErrorVersionNueva,
  avisarVersionNueva, _resetAvisoVersionNueva,
} from '../cargaPerezosa'
import { toast } from '../../components/shared/Toast'

vi.mock('../../components/shared/Toast', () => ({ toast: vi.fn() }))

const toastMock = vi.mocked(toast)

const falloChrome = () =>
  new TypeError('Failed to fetch dynamically imported module: https://sst-panel-neg.vercel.app/assets/preliquidacionPdf-CPgZ_pTN.js')

let reload: ReturnType<typeof vi.fn>
beforeEach(() => {
  toastMock.mockClear()
  _resetAvisoVersionNueva()
  reload = vi.fn()
  vi.stubGlobal('window', { location: { reload }, addEventListener: vi.fn() })
})
afterEach(() => vi.unstubAllGlobals())

describe('esFalloDeChunk', () => {
  it('reconoce las firmas de los navegadores y del preload de Vite', () => {
    expect(esFalloDeChunk(falloChrome())).toBe(true)
    expect(esFalloDeChunk(new TypeError('error loading dynamically imported module'))).toBe(true)   // Firefox
    expect(esFalloDeChunk(new TypeError('Importing a module script failed.'))).toBe(true)           // Safari
    expect(esFalloDeChunk(new Error('Unable to preload CSS for /assets/x.css'))).toBe(true)         // vite preload
  })
  it('NO confunde otros errores de generación con un chunk ausente', () => {
    expect(esFalloDeChunk(new Error('versión de origen no encontrada'))).toBe(false)
    expect(esFalloDeChunk(new TypeError("Cannot read properties of undefined (reading 'toDate')"))).toBe(false)
    expect(esFalloDeChunk(undefined)).toBe(false)
  })
})

describe('importarModulo', () => {
  it('éxito: devuelve el módulo tal cual, sin toasts', async () => {
    const mod = { generar: () => 42 }
    await expect(importarModulo(() => Promise.resolve(mod))).resolves.toBe(mod)
    expect(toastMock).not.toHaveBeenCalled()
  })

  it('chunk ausente: toast accionable con «Recargar», SIN recarga automática, y error MARCADO', async () => {
    await expect(importarModulo(() => Promise.reject(falloChrome())))
      .rejects.toBeInstanceOf(ErrorVersionNueva)

    expect(toastMock).toHaveBeenCalledTimes(1)
    const [mensaje, tipo, opts] = toastMock.mock.calls[0]
    expect(mensaje).toBe('Hay una versión nueva del panel — recarga e inténtalo de nuevo')
    expect(tipo).toBe('error')
    expect(opts?.accion?.etiqueta).toBe('Recargar')
    // La recarga JAMÁS es automática: solo el clic del usuario la dispara.
    expect(reload).not.toHaveBeenCalled()
    opts!.accion!.alActivar()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('otros errores pasan intactos al catch del caller (su toast genérico sigue vivo)', async () => {
    const e = new Error('versión de origen no encontrada')
    await expect(importarModulo(() => Promise.reject(e))).rejects.toBe(e)
    expect(toastMock).not.toHaveBeenCalled()
  })

  it('deduplica: listener global + envoltura sobre el mismo fallo = UN aviso', async () => {
    avisarVersionNueva()   // el listener de vite:preloadError llegó primero
    await expect(importarModulo(() => Promise.reject(falloChrome())))
      .rejects.toBeInstanceOf(ErrorVersionNueva)
    expect(toastMock).toHaveBeenCalledTimes(1)
  })
})
