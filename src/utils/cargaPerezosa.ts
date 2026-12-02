// Manejo CENTRAL del fallo de carga de módulos perezosos tras un deploy
// (caso real PRY-2026-059, 01-dic-2026): los generadores de documentos
// (preliquidación, liquidación, orden de compra) viven en chunks con hash;
// tras un deploy los hashes viejos desaparecen del dominio y una pestaña
// abierta de antes recibe el index.html en su lugar — el import() revienta
// con "Failed to fetch dynamically imported module". Aquí ese fallo se
// convierte en un aviso accionable; cualquier otro error sigue su camino.
import { toast } from '../components/shared/Toast'

/** Firmas con que los navegadores (y el preload de Vite) reportan un chunk
 *  que ya no existe. Cualquier otro mensaje NO es fallo de chunk. */
const FIRMAS_FALLO_CHUNK = [
  'Failed to fetch dynamically imported module',   // Chrome / Edge
  'error loading dynamically imported module',     // Firefox
  'Importing a module script failed',              // Safari
  'Unable to preload CSS',                         // __vitePreload (css de un chunk)
]

export function esFalloDeChunk(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  return FIRMAS_FALLO_CHUNK.some(f => msg.includes(f))
}

/** Error MARCADO: el aviso ya se mostró — el catch del caller no debe pisar
 *  el mensaje con su toast genérico de generación. */
export class ErrorVersionNueva extends Error {
  readonly causa: unknown
  constructor(causa: unknown) {
    super('Versión nueva del panel — el módulo pedido ya no existe en el servidor')
    this.name = 'ErrorVersionNueva'
    this.causa = causa
  }
}

let ultimoAviso = 0
/** Toast accionable con botón «Recargar». SIN recarga automática (una recarga
 *  sorpresiva a mitad de un formulario pierde trabajo — el usuario decide).
 *  Deduplicado: el listener global y la envoltura pueden detectar el mismo
 *  fallo; dos avisos idénticos apilados confunden. */
export function avisarVersionNueva() {
  const ahora = Date.now()
  if (ahora - ultimoAviso < 4000) return
  ultimoAviso = ahora
  toast('Hay una versión nueva del panel — recarga e inténtalo de nuevo', 'error', {
    accion: { etiqueta: 'Recargar', alActivar: () => { window.location.reload() } },
  })
}

/** SOLO para tests: resetea la deduplicación del aviso. */
export function _resetAvisoVersionNueva() { ultimoAviso = 0 }

/** Envoltura ÚNICA de los import() dinámicos de documentos. Chunk ausente →
 *  aviso accionable + ErrorVersionNueva (el caller retorna en silencio);
 *  cualquier otro error pasa intacto al manejo de siempre. */
export async function importarModulo<T>(carga: () => Promise<T>): Promise<T> {
  try {
    return await carga()
  } catch (e) {
    if (esFalloDeChunk(e)) {
      avisarVersionNueva()
      throw new ErrorVersionNueva(e)
    }
    throw e
  }
}

/** Listener global de Vite para los PRELOADS de un chunk (deps/CSS que el
 *  propio Vite precarga antes de ejecutar el import). Se registra UNA vez en
 *  main.tsx. No se hace preventDefault: el error sigue su curso hasta el
 *  catch del caller (que lo reconoce por firma) — aquí solo se avisa. */
export function registrarAvisoVersionNueva() {
  window.addEventListener('vite:preloadError', () => { avisarVersionNueva() })
}
