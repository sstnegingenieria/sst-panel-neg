// Permisos de UI del módulo Actas de entrega de EPP (SST-FT-AEP-18). Lo que importa: el
// array de UI y el helper `gestionaEpp()` de firestore.rules digan LO MISMO (si se separan, la
// UI muestra un botón que la regla rechaza o esconde algo que la regla sí permite).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ROLES_GESTIONA_EPP, puedeGestionarEppUI, veEppUI } from '../permisos'
import { ROLES_PANEL_WEB } from '../roles'

const REGLAS = readFileSync(resolve(__dirname, '../../../../firestore.rules'), 'utf8')

function rolesDelHelper(nombre: string): string[] {
  const re = new RegExp(`function\\s+${nombre}\\s*\\(\\)\\s*\\{[\\s\\S]*?in\\s*\\[([\\s\\S]*?)\\]`, 'm')
  const m = re.exec(REGLAS)
  if (!m) throw new Error(`No se encontró el helper ${nombre} en firestore.rules`)
  return [...m[1].matchAll(/'([a-z_]+)'/g)].map(x => x[1]).sort()
}

describe('espejo UI ⟷ firestore.rules', () => {
  // Quién puede leer/crear/firmar/modificar se prueba por COMPORTAMIENTO contra el emulador:
  // hooks/sigp/__tests__/permisosEppFirestoreRules.test.ts. Aquí queda solo la guarda barata
  // que corre en `npm test` y busca el helper por NOMBRE (no por posición en el archivo).
  it('ROLES_GESTIONA_EPP == gestionaEpp()', () => {
    expect([...ROLES_GESTIONA_EPP].sort()).toEqual(rolesDelHelper('gestionaEpp'))
  })
})

describe('quién gestiona las actas de EPP', () => {
  it('SOLO gestion_integral y admin (el acta lleva la cédula del colaborador)', () => {
    expect([...ROLES_GESTIONA_EPP].sort()).toEqual(['admin', 'gestion_integral'])
    expect(puedeGestionarEppUI('gestion_integral')).toBe(true)
    expect(puedeGestionarEppUI('admin')).toBe(true)
  })
  it('ningún otro rol del panel ve ni gestiona el módulo', () => {
    for (const r of ROLES_PANEL_WEB) {
      if (r === 'gestion_integral' || r === 'admin') continue
      expect(puedeGestionarEppUI(r)).toBe(false)
      expect(veEppUI(r)).toBe(false)
    }
    expect(puedeGestionarEppUI(undefined)).toBe(false)
  })
})
