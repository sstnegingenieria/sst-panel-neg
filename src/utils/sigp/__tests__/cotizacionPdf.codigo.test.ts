// @vitest-environment node
// Hotfix dic-2026: el CÓDIGO largo (p. ej. CCPIPM10565001) no puede salirse de
// su columna en la cotización. Fuentes reales del PDF (public/fonts).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { generarPdfCotizacion, type DatosPdfCotizacion } from '../cotizacionPdf'

const pub = (f: string) => {
  const b = readFileSync(resolve(__dirname, '../../../../public', f))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}
const assets = () => ({
  logo: pub('logo-neg-full.png'), logoGris: pub('logo-neg-gris.png'), qr: pub('qr-web.png'),
  regular: pub('fonts/Montserrat-Regular.ttf'), semibold: pub('fonts/Montserrat-SemiBold.ttf'),
  bold: pub('fonts/Montserrat-Bold.ttf'),
})

describe('generarPdfCotizacion — código largo', () => {
  it('con códigos largos sin espacios genera el PDF (la fila crece, sin error)', async () => {
    const items = ['CCPIPM10565001', 'ABCDEFGHIJKLMNOPQRSTUVWXY', ''].map((codigo, i) => ({
      origen: 'catalogo', codigo, descripcion: `Ítem ${i + 1} de prueba`, unidad: 'UND',
      valor_unitario: 1000, cantidad: 1, valor_total: 1000, capitulo: 'MATERIALES',
    }))
    const datos = {
      consecutivo: 'COT-2026-999', versionNum: 1, asunto: 'Prueba', clienteNombre: 'Cliente',
      fechaEmision: new Date(2026, 11, 7), validezDias: 30, esquema: 'iva', ivaPct: 19, items,
      totales: { costos_directos: 3000, iva: 570, total: 3570 }, modo: 'capitulo',
      condiciones: {}, firmante: { nombre: 'Prueba' },
    } as unknown as DatosPdfCotizacion
    const pdf = await generarPdfCotizacion(datos, assets())
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1)
  }, 60_000)
})
