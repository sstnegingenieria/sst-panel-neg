// Candado de emulador (01-dic-2026): el incidente fue un build hecho con
// `--mode development` pero NODE_ENV=production → DEV=false → bundle "de
// pruebas" apuntando a producción. La combinación debe morir ruidosa.
import { describe, it, expect } from 'vitest'
import { mensajeCandadoEmulador } from '../candadoEmulador'

describe('mensajeCandadoEmulador', () => {
  it('aborta el caso del incidente: modo development SIN DEV (build con NODE_ENV=production)', () => {
    const m = mensajeCandadoEmulador('development', false)
    expect(m).toMatch(/CANDADO DE EMULADOR/)
    expect(m).toMatch(/PRODUCCIÓN/)
  })
  it('dev server normal (development + DEV): sano', () => {
    expect(mensajeCandadoEmulador('development', true)).toBeNull()
  })
  it('build de producción real (production + !DEV): sano — es el bundle de Vercel', () => {
    expect(mensajeCandadoEmulador('production', false)).toBeNull()
  })
})
