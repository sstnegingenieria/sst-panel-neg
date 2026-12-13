import { defineConfig } from 'vitest/config'

// Config mínima de la medición de la puerta
// (scripts/sigp/puerta-clases.pozo.ts). Aparte de la suite a propósito: sale a
// la red y su resultado cambia a diario.
// Uso: npx vitest run --config vitest.puerta.config.ts
export default defineConfig({
  test: {
    include: ['scripts/sigp/puerta-clases.pozo.ts'],
    environment: 'node',
    testTimeout: 900_000,
    reporters: ['verbose'],
  },
})
