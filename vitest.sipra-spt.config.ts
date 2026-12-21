import { defineConfig } from 'vitest/config'

// Config mínima de la medición SIPRA / SPT (scripts/sigp/sipra-spt.pozo.ts).
// Aparte de la suite a propósito: sale a la red y su resultado cambia a diario.
// Uso: npx vitest run --config vitest.sipra-spt.config.ts
export default defineConfig({
  test: {
    include: ['scripts/sigp/sipra-spt.pozo.ts'],
    environment: 'node',
    testTimeout: 900_000,
    reporters: ['verbose'],
  },
})
