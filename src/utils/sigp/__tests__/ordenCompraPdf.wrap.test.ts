// @vitest-environment node
// FIX del PDF de OC (dic-2026): el código del ítem no puede pisar la
// descripción y la descripción va COMPLETA con ajuste de línea (sin truncar
// en silencio). Se mide con las fuentes REALES del PDF (public/fonts).
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PDFDocument, type PDFFont } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { lineasFilaOC, columnasOC, generarPdfOrdenCompra } from '../ordenCompraPdf'
import type { LineaOrdenCompra } from '../../../types/sigp/ordenCompra'

const pub = (f: string) => {
  const b = readFileSync(resolve(__dirname, '../../../../public', f))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}
const assets = () => ({
  logo: pub('logo-neg-full.png'), logoGris: pub('logo-neg-gris.png'), qr: pub('qr-web.png'),
  regular: pub('fonts/Montserrat-Regular.ttf'), semibold: pub('fonts/Montserrat-SemiBold.ttf'),
  bold: pub('fonts/Montserrat-Bold.ttf'),
})

let fR: PDFFont, fS: PDFFont
beforeAll(async () => {
  const d = await PDFDocument.create()
  d.registerFontkit(fontkit)
  fR = await d.embedFont(assets().regular)
  fS = await d.embedFont(assets().semibold)
})

const DESC_LARGA = Array.from({ length: 60 }, (_, i) =>
  `Suministro e instalación de tubería conduit galvanizada EMT de 3/4" tramo ${i + 1} incluye accesorios, uniones y soportería`).join(' ')
const COD_LARGO = 'INP-0001-ESTRUCTURA-METALICA-GALVANIZADA-CALIBRE-14'

describe('lineasFilaOC — el código no invade la descripción', () => {
  for (const conIva of [true, false]) {
    it(`código largo partido dentro de su columna (conIva=${conIva})`, () => {
      const { xCod, xDesc, wCodTexto } = columnasOC(conIva)
      const { codigo } = lineasFilaOC({ codigo: COD_LARGO, descripcion: 'x' }, fR, fS, conIva)
      expect(codigo.length).toBeGreaterThan(1)
      for (const l of codigo) {
        const ancho = fS.widthOfTextAtSize(l, 7.5)
        expect(ancho).toBeLessThanOrEqual(wCodTexto)
        expect(xCod + ancho).toBeLessThan(xDesc)          // jamás pisa la descripción
      }
      expect(codigo.join('')).toBe(COD_LARGO)             // el código tampoco se pierde
    })
  }

  it('descripción larga: COMPLETA (sin tope ni «…») y dentro de su ancho', () => {
    const { wDesc } = columnasOC(true)
    const { descripcion, nLineas, alto } = lineasFilaOC({ codigo: '4.1.1', descripcion: DESC_LARGA }, fR, fS, true)
    expect(descripcion.join(' ')).toBe(DESC_LARGA)
    expect(descripcion.some(l => l.includes('…'))).toBe(false)
    expect(descripcion.length).toBeGreaterThan(40)
    for (const l of descripcion) expect(fR.widthOfTextAtSize(l, 8)).toBeLessThanOrEqual(wDesc)
    expect(nLineas).toBe(descripcion.length)
    expect(alto).toBe(nLineas * 11 + 10)
  })

  it('el alto de la fila es el del bloque MAYOR (código más alto que la descripción)', () => {
    const r = lineasFilaOC({ codigo: COD_LARGO, descripcion: 'Corta' }, fR, fS, true)
    expect(r.nLineas).toBe(r.codigo.length)
  })

  it('fila normal (código corto, descripción de una línea) conserva el alto histórico', () => {
    const r = lineasFilaOC({ codigo: '3.5.18', descripcion: 'Cemento gris x 50 kg' }, fR, fS, true)
    expect(r.codigo).toEqual(['3.5.18'])
    expect(r.alto).toBe(21)                               // 1 × 11 + 10, como antes
  })
})

describe('generarPdfOrdenCompra — descripción larga de punta a punta', () => {
  const base = {
    consecutivo: 'OC-2026-999', proyectoConsecutivo: 'PRY-2026-001', fecha: new Date(2026, 11, 2),
    proveedor: { razonSocial: 'TOXEMENT S.A.', identificacion: '8600902223', tipoIdentificacion: 'nit' },
    valorTotal: 0, firmante: { nombre: 'Prueba' },
  }
  const linea = (descripcion: string, codigo?: string): LineaOrdenCompra =>
    ({ descripcion, codigo, unidad: 'Und', cantidad: 1, valor_unitario: 1000, valor: 1000, iva_pct: 19 }) as LineaOrdenCompra

  it('una fila más alta que una hoja se reparte en varias páginas (no se corta)', async () => {
    const enorme = Array.from({ length: 3 }, () => DESC_LARGA).join(' ')
    expect(lineasFilaOC({ descripcion: enorme }, fR, fS, true).nLineas).toBeGreaterThan(100)
    const pdf = await generarPdfOrdenCompra({ ...base, lineas: [linea(enorme, COD_LARGO)] }, assets())
    const doc = await PDFDocument.load(pdf)
    expect(doc.getPageCount()).toBeGreaterThan(1)
  }, 60_000)

  it('OC normal sigue en una página', async () => {
    const pdf = await generarPdfOrdenCompra({ ...base, lineas: [linea('Cemento gris x 50 kg', '3.5.18')] }, assets())
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1)
  }, 60_000)
})
