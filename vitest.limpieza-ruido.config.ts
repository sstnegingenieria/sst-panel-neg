import { defineConfig } from 'vitest/config'

// Config mínima de la medición de limpieza del ruido
// (scripts/sigp/limpieza-ruido.pozo.ts). Aparte de la suite a propósito: sale a
// la red y su resultado cambia con el dataset.
// Uso: npx vitest run --config vitest.limpieza-ruido.config.ts
export default defineConfig({
  test: {
    include: ['scripts/sigp/limpieza-ruido.pozo.ts'],
    environment: 'node',
    testTimeout: 900_000,
    reporters: ['verbose'],
  },
})
