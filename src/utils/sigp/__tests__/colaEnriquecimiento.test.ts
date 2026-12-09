import { describe, it, expect } from 'vitest'
import {
  TOPE_APERTURAS_CORRIDA,
  topeEfectivo,
  estaEnriquecida,
  construirCola,
  compararPorCierre,
  avisoDeCola,
  type CandidataEnriquecimiento,
} from '../colaEnriquecimiento'

const cand = (
  id: string,
  cierre: string | null = null,
  extra: Partial<CandidataEnriquecimiento> = {},
): CandidataEnriquecimiento => ({
  id,
  url_proceso: `https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.${id}`,
  cierre_iso: cierre,
  ...extra,
})

const capturaValida = {
  capturado_en: '2026-12-02T11:30:00.000Z',
  cronograma_crudo: [{ etiqueta: 'Plazo para manifestación de Interés', valor_texto: '24/11/2026 5:00:00 PM' }],
}

describe('el tope es una constante y la configuración solo puede bajar', () => {
  // El test fija EL NÚMERO, no la existencia del tope. Si alguien cambia la
  // constante, este test falla y obliga a justificarlo en el PR.
  it('la constante vale 15', () => {
    expect(TOPE_APERTURAS_CORRIDA).toBe(15)
  })

  it('una configuración por encima del tope NO lo sube', () => {
    expect(topeEfectivo(10_000)).toBe(15)
    expect(topeEfectivo(16)).toBe(15)
  })

  it('una configuración por debajo del tope SÍ baja', () => {
    expect(topeEfectivo(5)).toBe(5)
    expect(topeEfectivo(0)).toBe(0)
  })

  it('ausente o basura cae en el tope, no en cero ni en infinito', () => {
    expect(topeEfectivo(undefined)).toBe(15)
    expect(topeEfectivo(null)).toBe(15)
    expect(topeEfectivo(Number.NaN)).toBe(15)
    expect(topeEfectivo(Number.POSITIVE_INFINITY)).toBe(15)
    expect(topeEfectivo(-7)).toBe(0)
  })
})

describe('INVARIANTE · un documento no enriquecido nunca se ve como enriquecido', () => {
  // Esta es la que importa. Equivocarse hacia «no enriquecido» cuesta una
  // apertura; equivocarse hacia «enriquecido» deja un proceso sin cronograma
  // presentándose como completo — un cero silencioso con otro nombre.
  const noEnriquecidos: Array<[string, unknown]> = [
    ['sin el campo', {}],
    ['fuente null', { fuente_portal: null }],
    ['fuente undefined', { fuente_portal: undefined }],
    ['captura vacía', { fuente_portal: {} }],
    ['sin fecha de captura', { fuente_portal: { cronograma_crudo: capturaValida.cronograma_crudo } }],
    ['fecha de captura null', { fuente_portal: { capturado_en: null, cronograma_crudo: capturaValida.cronograma_crudo } }],
    ['fecha de captura vacía', { fuente_portal: { capturado_en: '   ', cronograma_crudo: capturaValida.cronograma_crudo } }],
    ['fecha de captura no-string', { fuente_portal: { capturado_en: 1764000000000, cronograma_crudo: capturaValida.cronograma_crudo } }],
    ['cronograma ausente', { fuente_portal: { capturado_en: capturaValida.capturado_en } }],
    ['cronograma null', { fuente_portal: { capturado_en: capturaValida.capturado_en, cronograma_crudo: null } }],
    ['cronograma VACÍO', { fuente_portal: { capturado_en: capturaValida.capturado_en, cronograma_crudo: [] } }],
    ['cronograma no-array', { fuente_portal: { capturado_en: capturaValida.capturado_en, cronograma_crudo: 'nada' } }],
    ['fuente no-objeto', { fuente_portal: 'si' }],
    ['el documento entero null', null],
    ['el documento entero undefined', undefined],
  ]

  for (const [etiqueta, doc] of noEnriquecidos) {
    it(`NO se ve enriquecido: ${etiqueta}`, () => {
      expect(estaEnriquecida(doc as never)).toBe(false)
    })
  }

  it('solo con captura fechada Y cronograma con al menos una fila es true', () => {
    expect(estaEnriquecida({ fuente_portal: capturaValida })).toBe(true)
  })

  it('y por lo tanto una no enriquecida SIEMPRE entra a la cola', () => {
    for (const [, doc] of noEnriquecidos) {
      const c = { ...cand('x'), ...(doc as object ?? {}) } as CandidataEnriquecimiento
      const cola = construirCola([c])
      expect(cola.abrir.length + cola.pendientes.length + cola.sin_url.length).toBe(1)
    }
  })

  it('una enriquecida NO se vuelve a abrir', () => {
    const cola = construirCola([cand('a', null, { fuente_portal: capturaValida })])
    expect(cola.abrir).toHaveLength(0)
    expect(cola.pendientes).toHaveLength(0)
    expect(cola.sin_url).toHaveLength(0)
  })
})

describe('prioridad: el cierre más cercano primero, sin fecha al final', () => {
  it('ordena por cierre ascendente', () => {
    const xs = [cand('c', '2026-12-20'), cand('a', '2026-12-05'), cand('b', '2026-12-11')]
    expect([...xs].sort(compararPorCierre).map((x) => x.id)).toEqual(['a', 'b', 'c'])
  })

  it('las sin fecha de cierre van AL FINAL', () => {
    const xs = [cand('z', null), cand('a', '2026-12-05')]
    expect([...xs].sort(compararPorCierre).map((x) => x.id)).toEqual(['a', 'z'])
  })

  it('empate de fecha se desempata por id, para que el orden sea estable', () => {
    const xs = [cand('b', '2026-12-05'), cand('a', '2026-12-05')]
    expect([...xs].sort(compararPorCierre).map((x) => x.id)).toEqual(['a', 'b'])
  })
})

describe('lo que queda por fuera del tope NO queda callado', () => {
  const muchas = Array.from({ length: 20 }, (_, i) =>
    cand(String(i).padStart(2, '0'), `2026-12-${String(i + 5).padStart(2, '0')}`))

  it('corta en el tope y el resto sale como pendiente_tope', () => {
    const cola = construirCola(muchas)
    expect(cola.abrir).toHaveLength(15)
    expect(cola.pendientes).toHaveLength(5)
    expect(cola.tope).toBe(15)
    expect(cola.pendientes.every((p) => p.estado === 'pendiente_tope')).toBe(true)
  })

  it('ninguna candidata se pierde entre los tres cubos', () => {
    const cola = construirCola(muchas)
    const ids = [...cola.abrir, ...cola.pendientes, ...cola.sin_url].map((e) => e.id).sort()
    expect(ids).toEqual(muchas.map((m) => m.id).sort())
  })

  it('las pendientes son las de cierre MÁS LEJANO, no las primeras que llegaron', () => {
    const cola = construirCola(muchas)
    expect(cola.pendientes.map((p) => p.id)).toEqual(['15', '16', '17', '18', '19'])
  })

  it('la frase del pendiente dice por qué quedó por fuera', () => {
    const cola = construirCola(muchas)
    expect(cola.pendientes[0].frase).toContain('pendiente de enriquecer')
    expect(cola.pendientes[0].frase).toContain('tope del día alcanzado')
  })

  it('el aviso de pantalla declara cuántas y con qué tope', () => {
    const aviso = avisoDeCola(construirCola(muchas))
    expect(aviso).toContain('5 proceso(s)')
    expect(aviso).toContain('tope de 15')
  })

  it('sin nada que declarar, no hay aviso: lo normal no se anuncia', () => {
    expect(avisoDeCola(construirCola([cand('a', '2026-12-05')]))).toBeNull()
  })

  it('con el tope bajado por configuración, la frase y el corte lo reflejan', () => {
    const cola = construirCola(muchas, 3)
    expect(cola.abrir).toHaveLength(3)
    expect(cola.pendientes).toHaveLength(17)
    expect(avisoDeCola(cola)).toContain('tope de 3')
  })
})

describe('sin dirección de la fuente no se abre nada: no se inventa la URL', () => {
  it('una candidata sin url sale en su propio cubo, visible', () => {
    const cola = construirCola([{ id: 'x', url_proceso: null, cierre_iso: '2026-12-05' }])
    expect(cola.abrir).toHaveLength(0)
    expect(cola.sin_url).toHaveLength(1)
    expect(cola.sin_url[0].estado).toBe('sin_url')
    expect(avisoDeCola(cola)).toContain('no traen dirección de detalle')
  })

  it('una url en blanco cuenta como ausente', () => {
    const cola = construirCola([{ id: 'x', url_proceso: '   ', cierre_iso: null }])
    expect(cola.sin_url).toHaveLength(1)
  })
})
