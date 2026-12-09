import { defineConfig } from 'vitest/config'

// Config mínima de la reconciliación con el RUP
// (scripts/sigp/rup-cruce.pozo.ts). Aparte de la suite a propósito:
// sale a la red y su resultado cambia a diario.
// Uso: npx vitest run --config vitest.rup-cruce.config.ts
export default defineConfig({
  test: {
    include: ['scripts/sigp/rup-cruce.pozo.ts'],
    environment: 'node',
    testTimeout: 900_000,
    reporters: ['verbose'],
  },
})
