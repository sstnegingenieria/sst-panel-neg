import { defineConfig } from 'vitest/config'

// Config mínima de la medición Telecom / familia 43
// (scripts/sigp/telecom-familia43.pozo.ts). Aparte de la suite a propósito:
// sale a la red y su resultado cambia a diario.
// Uso: npx vitest run --config vitest.telecom-43.config.ts
export default defineConfig({
  test: {
    include: ['scripts/sigp/telecom-familia43.pozo.ts'],
    environment: 'node',
    testTimeout: 900_000,
    reporters: ['verbose'],
  },
})
