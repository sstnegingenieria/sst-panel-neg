import { describe, expect, it } from 'vitest'
import {
  desmintieronAlBuscador, patchConfirmacionDelBuscador, patchDeshacerConfirmacion,
  sePuedeDeshacer,
} from '../confirmacionBuscador'
import { patchConfirmacionSecop, sinConfirmarEnSecop } from '../publicacionSecop'

const ana = { uid: 'u1', nombre: 'Ana' }
const FICHA = 'https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index'
  + '?noticeUID=CO1.NTC.9000001&isFromPublicArea=True'
const GENERICA = 'https://community.secop.gov.co/STS/Users/Login/Index'
const enDuda = {
  origen: 'secop_ii', estado_fuente: 'borrador', url_proceso: GENERICA,
  id_secop: 'CO1.NTC.9000001', cronograma: { publicacion: null },
}
const marcado = () => ({
  ...enDuda,
  ...patchConfirmacionDelBuscador(enDuda, ana, 1, '2026-12-29', FICHA),
})

describe('lo que marca el buscador', () => {
  it('guarda lo que había y deja de estar en duda', () => {
    const d = marcado()
    expect(d).toMatchObject({ url_proceso: FICHA, publicado_en_secop_el: '2026-12-29' })
    expect(d.confirmacion_secop).toMatchObject({
      respuesta: 'publicado', via: 'buscador', enlace: FICHA,
      enlace_anterior: GENERICA, publicado_antes: null,
    })
    expect(sinConfirmarEnSecop(d)).toBe(false)
  })

  it('se deshace: vuelven el enlace y la fecha de antes, y vuelve la duda', () => {
    const d = marcado()
    expect(sePuedeDeshacer(d)).toBe(true)
    const vuelto = { ...d, ...patchDeshacerConfirmacion(d, ana, 2, '2026-12-29') }
    expect(vuelto).toMatchObject({ url_proceso: GENERICA, publicado_en_secop_el: null })
    expect(vuelto.confirmacion_secop.respuesta).toBe('deshecho')
    expect(sinConfirmarEnSecop(vuelto)).toBe(true)
    expect(desmintieronAlBuscador(vuelto)).toBe(true)
    // Responder otra cosa después no borra el desmentido.
    const despues = { ...vuelto, ...patchConfirmacionSecop('no_aparece', ana, 3, '2026-12-29', enDuda.id_secop) }
    expect(desmintieronAlBuscador(despues)).toBe(true)
  })

  it('con prueba propia de la fuente ya no se deshace', () => {
    expect(sePuedeDeshacer({ ...marcado(), cronograma: { publicacion: 'x' } })).toBe(false)
    expect(sePuedeDeshacer({ ...marcado(), url_proceso: `${FICHA}&otro=1` })).toBe(false)
  })

  it('deshacer lo de una PERSONA no toca el enlace ni calla al buscador', () => {
    const d = { ...enDuda, ...patchConfirmacionSecop('publicado', ana, 1, '2026-12-29', enDuda.id_secop) }
    expect(sePuedeDeshacer(d)).toBe(true)
    const p = patchDeshacerConfirmacion(d, ana, 2, '2026-12-29')
    expect(p).not.toHaveProperty('url_proceso')
    expect(desmintieronAlBuscador({ ...d, ...p })).toBe(false)
  })

  it('republicado (otro aviso): el desmentido deja de valer', () => {
    const d = marcado()
    const vuelto = { ...d, ...patchDeshacerConfirmacion(d, ana, 2, '2026-12-29') }
    expect(desmintieronAlBuscador({ ...vuelto, id_secop: 'CO1.NTC.9000002' })).toBe(false)
  })
})
