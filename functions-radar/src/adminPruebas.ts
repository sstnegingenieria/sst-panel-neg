/**
 * PUENTE PARA LAS PRUEBAS — no entra en el bundle de despliegue.
 *
 * Los tests del panel viven en `src/` y su `node_modules` no tiene
 * `firebase-admin` (es dependencia de ESTE codebase, no del panel). Este
 * archivo re-exporta lo que la batería de emulador necesita para sembrar y
 * leer con el MISMO privilegio y el MISMO SDK que usa la función real: así el
 * test no inventa un camino de escritura distinto al de producción.
 *
 * No lo importa `index.ts`, así que esbuild nunca lo empaqueta. Único
 * consumidor: `src/hooks/sigp/__tests__/obligacionCierreEmulador.test.ts`.
 */
export { getFirestore, Timestamp } from 'firebase-admin/firestore'
export type { Firestore } from 'firebase-admin/firestore'
