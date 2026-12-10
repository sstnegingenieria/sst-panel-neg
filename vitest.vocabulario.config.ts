import { defineConfig } from 'vitest/config'

// Config mínima de la medición del vocabulario
// (scripts/sigp/vocabulario-expansion.pozo.ts). Aparte de la suite a
// propósito: sale a la red y su resultado cambia a diario.
// Uso: npx vitest run --config vitest.vocabulario.config.ts
export default defineConfig({
  test: {
    include: ['scripts/sigp/vocabulario-expansion.pozo.ts'],
    environment: 'node',
    testTimeout: 900_000,
    reporters: ['verbose'],
  },
})
