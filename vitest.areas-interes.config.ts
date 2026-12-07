import { defineConfig } from 'vitest/config'

// Config mínima de la medición del área de interés de SECOP
// (scripts/sigp/areas-interes-secop.pozo.ts). Aparte de la suite a propósito:
// sale a la red y su resultado cambia a diario.
// Uso: npx vitest run --config vitest.areas-interes.config.ts
export default defineConfig({
  test: {
    include: ['scripts/sigp/areas-interes-secop.pozo.ts'],
    environment: 'node',
    testTimeout: 600_000,
    reporters: ['verbose'],
  },
})
