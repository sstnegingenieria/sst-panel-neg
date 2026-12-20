import { defineConfig } from 'vitest/config'

// Config mínima de la medición «lever por entidad de confianza»
// (scripts/sigp/lever-entidad.pozo.ts). Aparte de la suite a propósito: sale a
// la red y su resultado cambia a diario.
// Uso: npx vitest run --config vitest.lever.config.ts
export default defineConfig({
  test: {
    include: ['scripts/sigp/lever-entidad.pozo.ts'],
    environment: 'node',
    testTimeout: 1_800_000,
    reporters: ['verbose'],
  },
})
