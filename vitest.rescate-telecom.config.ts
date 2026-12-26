import { defineConfig } from 'vitest/config'

// Config mínima de la medición «rescate telecom/alturas sin código»
// (scripts/sigp/rescate-telecom.pozo.ts). Aparte de la suite a propósito: sale
// a la red y su resultado cambia a diario.
// Uso: npx vitest run --config vitest.rescate-telecom.config.ts
export default defineConfig({
  test: {
    include: ['scripts/sigp/rescate-telecom.pozo.ts'],
    environment: 'node',
    testTimeout: 1_800_000,
    reporters: ['verbose'],
  },
})
