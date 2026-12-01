// CANDADO DE EMULADOR (01-dic-2026). Incidente de origen: un build de E2E
// hecho con `vite build --mode development` compiló `import.meta.env.DEV`
// como false (Vite fija NODE_ENV=production en todo build salvo que ya venga
// definido) → el bundle "de emulador" apuntó auth y Firestore a PRODUCCIÓN
// y solo se notó porque el login de prueba rebotó. Este candado hace que esa
// combinación muera RUIDOSA al arrancar la app, antes de cualquier llamada.
//
// Función PURA (testeable sin inicializar Firebase): config.ts la evalúa con
// los valores reales de import.meta.env.

/** null = configuración sana; string = mensaje del abort (se lanza tal cual). */
export function mensajeCandadoEmulador(modo: string, dev: boolean): string | null {
  if (modo === 'development' && !dev) {
    return (
      'CANDADO DE EMULADOR: este bundle se construyó con --mode development ' +
      'pero SIN la conexión al emulador (import.meta.env.DEV quedó en false, ' +
      'porque el build corrió con NODE_ENV=production). Auth y Firestore ' +
      'apuntarían a PRODUCCIÓN. Para un build de pruebas usa: ' +
      'NODE_ENV=development npx vite build --mode development — o sirve el ' +
      'panel con `npx vite` (dev server), que siempre conecta al emulador.'
    )
  }
  return null
}
