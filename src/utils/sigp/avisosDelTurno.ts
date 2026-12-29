// Las frases de un turno que no salió completo: qué pasó y qué hacer. Puro. El
// lote viene de afuera: cada campo se revisa antes de usarlo.
import { fechaEnPalabras } from './bandejaLicitaciones'

const A_MANO = 'busque usted y oprima «Enviar lo que veo al panel»'

export function fraseDeCorte(falla: string): string {
  switch (falla) {
    case 'captcha':
      return 'SECOP pidió un captcha y la búsqueda automática se detuvo: si quiere, '
        + `resuélvalo en esa pestaña, ${A_MANO}.`
    case 'estructura_cambiada':
      return 'La página de SECOP cambió y la búsqueda se detuvo sin seguir a ciegas: '
        + 'avise a soporte antes de volver a intentarlo.'
    case 'sin_respuesta':
      return `SECOP no respondió a tiempo y la búsqueda se detuvo: espere un rato o ${A_MANO}.`
    case 'error_pagina':
      return 'No se pudo leer la pestaña de SECOP y la búsqueda se detuvo: ciérrela y vuelva '
        + 'a oprimir el ícono.'
    default:
      return `La búsqueda se detuvo (${falla}): si se repite, avise a soporte.`
  }
}

const FORMA_ISO = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/

/** «28 de diciembre, 3:21 p. m.», o `null` si no es una fecha. */
function cuando(iso: unknown): string | null {
  const m = typeof iso === 'string' ? iso.match(FORMA_ISO) : null
  if (!m) return null
  const hora = Number(m[2])
  return `${fechaEnPalabras(m[1])}, ${hora % 12 || 12}:${m[3]} ${hora < 12 ? 'a. m.' : 'p. m.'}`
}

/** Una línea por palabra que no alcanzó a verse hasta su fecha. */
export function huecosDelLote(lote: { avisos?: unknown }): string[] {
  if (!Array.isArray(lote.avisos)) return []
  return lote.avisos.flatMap((crudo): string[] => {
    const a = (crudo ?? {}) as Record<string, unknown>
    if (a.codigo !== 'hueco' || typeof a.palabra !== 'string') return []
    const desde = cuando(a.desde_iso)
    const hasta = cuando(a.fecha_mas_antigua_iso)
    const tramo = desde && hasta ? `del ${desde} al ${hasta}`
      : desde ? `desde el ${desde}`
        : hasta ? `lo anterior al ${hasta}` : 'una parte'
    const sigue = a.motivo === 'sin_respuesta'
      ? 'El próximo turno vuelve a leer ese tramo.'
      : 'El radar los trae en unos días.'
    const punto = tramo.endsWith('.') ? '' : '.'
    return [`${a.palabra.slice(0, 60)}: faltó ver ${tramo}${punto} ${sigue}`]
  })
}
