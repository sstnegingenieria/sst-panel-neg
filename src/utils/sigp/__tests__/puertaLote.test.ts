/**
 * LA PUERTA DE ENTRADA
 *
 * El lote viene de afuera, así que lo que se prueba aquí no es el caso feliz
 * sino los torcidos: campos de otro tipo, identificadores con otra forma,
 * enlaces ajenos, la misma licitación dos veces, y los dos identificadores que
 * no se pueden cruzar solos.
 */

import { describe, it, expect } from 'vitest'
import {
  MAX_FILAS_LOTE, noticeUidValido, urlFichaDe, validarFila, noticeUidDeUrl,
  claveEntidadReferencia, indicePorNoticeUid, planearLote,
  PISO_MINIMO_COP, PISO_MAXIMO_COP, MAX_FICHAS_TURNO, LA_FICHA_DECIDE_EL_PISO,
  desdeDelLote, fichasDelMensaje,
  type DocExistente, type LoteCrudo,
} from '../puertaLote'
import { PISO_POR_ZONA_COP } from '../semaforo'

const BANDEJA_VACIA = indicePorNoticeUid([])

/**
 * Una entidad cuyo nombre NO dice dónde queda: ni departamento, ni municipio
 * al final. Es el caso «sin zona», que antes de D (27-dic-2026) era el único.
 */
const SIN_LUGAR = 'FONDO ROTATORIO DE LA REGISTRADURIA NACIONAL DEL ESTADO CIVIL'

/** El objeto de la fila sana. Los documentos que SON ese proceso lo repiten. */
const OBJ = 'MANTENIMIENTO DE LA CUBIERTA DE LA SEDE ADMINISTRATIVA'

/** Una fila sana, para torcerle una cosa a la vez. */
function fila(extra: Record<string, unknown> = {}) {
  return {
    id_secop: 'CO1.NTC.11408169',
    referencia: 'MC-100-2026 (Presentación de oferta)',
    referencia_sin_fase: 'MC-100-2026',
    entidad: 'ALCALDIA DE CHIA',
    descripcion: 'MANTENIMIENTO DE LA CUBIERTA DE LA SEDE ADMINISTRATIVA',
    fase: 'Presentación de oferta',
    estado: 'Publicado',
    publicacion_iso: '2026-12-23T15:21:00-05:00',
    cuantia_cop: 85_000_000,
    palabra_origen: 'mantenimiento',
    url_ficha: 'https://community.secop.gov.co/Public/…',
    sin_identificador: false,
    ...extra,
  }
}

function lote(procesos: unknown[], extra: Partial<LoteCrudo> = {}): LoteCrudo {
  return { turno_id: 'turno-1', procesos, ok: true, motivo: null, ...extra }
}

describe('puerta · el identificador del aviso', () => {
  it('acepta la forma exacta del buscador público', () => {
    expect(noticeUidValido('CO1.NTC.11408169')).toBe('CO1.NTC.11408169')
    expect(noticeUidValido('  co1.ntc.11408169  ')).toBe('CO1.NTC.11408169')
  })

  it('rechaza cualquier otra forma, incluido el identificador del dato abierto', () => {
    // `CO1.REQ` es el del conjunto abierto: existe, es válido en su mundo, y
    // NO es lo que el botón ve. Aceptarlo mezclaría dos espacios de
    // identificadores que no se corresponden.
    for (const v of ['CO1.REQ.11537614', 'CO1.BDOS.123', 'CO1.NTC.', 'NTC.123',
      'CO1.NTC.abc', '', null, undefined, 42, { id: 'CO1.NTC.1' }]) {
      expect(noticeUidValido(v), String(v)).toBeNull()
    }
  })

  it('la URL de la ficha se ARMA desde el dominio oficial', () => {
    const u = urlFichaDe('CO1.NTC.11408169')
    expect(u).toContain('https://community.secop.gov.co/Public/')
    expect(u).toContain('noticeUID=CO1.NTC.11408169')
    expect(u).toContain('isFromPublicArea=True')
  })

  it('el enlace que venga en el lote NO se guarda: se reemplaza', () => {
    const { fila: f } = validarFila(fila({
      url_ficha: 'https://sitio-de-otro.example/robar?x=1',
    }))
    expect(f!.url_ficha).toBe(urlFichaDe('CO1.NTC.11408169'))
    expect(f!.url_ficha).not.toContain('sitio-de-otro')
  })
})

describe('puerta · validación campo por campo', () => {
  it('una fila sana pasa entera', () => {
    const { fila: f, campos_descartados } = validarFila(fila())
    expect(campos_descartados).toEqual([])
    expect(f).toMatchObject({
      notice_uid: 'CO1.NTC.11408169',
      referencia_sin_fase: 'MC-100-2026',
      entidad: 'ALCALDIA DE CHIA',
      cuantia_cop: 85_000_000,
    })
  })

  it('un número que llega como TEXTO se descarta, no se convierte', () => {
    // Convertirlo sería aceptar que la otra parte mande lo que quiera con tal
    // de que se parezca. El campo se pierde y queda contado.
    const { fila: f, campos_descartados } = validarFila(fila({ cuantia_cop: '85000000' }))
    expect(f!.cuantia_cop).toBeNull()
    expect(campos_descartados).toContain('cuantia_cop')
  })

  it('una cuantía de 0 es «no se sabe», no «vale cero»', () => {
    // El buscador imprime '-' y 0 indistintamente. Si 0 fuera un valor, todo
    // proceso sin cuantía caería bajo el piso y se excluiría en silencio.
    const { fila: f } = validarFila(fila({ cuantia_cop: 0 }))
    expect(f!.cuantia_cop).toBeNull()
  })

  it('una fecha que no es fecha se descarta', () => {
    const { fila: f, campos_descartados } = validarFila(fila({ publicacion_iso: 'ayer' }))
    expect(f!.publicacion_iso).toBeNull()
    expect(campos_descartados).toContain('publicacion_iso')
  })

  it('un identificador con otra forma se descarta y la fila sobrevive', () => {
    const { fila: f, campos_descartados } = validarFila(fila({ id_secop: 'CO1.REQ.999' }))
    expect(f).not.toBeNull()
    expect(f!.notice_uid).toBeNull()
    expect(f!.url_ficha).toBeNull()
    expect(campos_descartados).toContain('id_secop')
  })

  it('sin entidad NI objeto la fila es inutilizable', () => {
    const { fila: f } = validarFila(fila({ entidad: '', descripcion: '   ' }))
    expect(f).toBeNull()
  })

  it('con una de las dos, sobrevive', () => {
    expect(validarFila(fila({ entidad: '' })).fila).not.toBeNull()
    expect(validarFila(fila({ descripcion: '' })).fila).not.toBeNull()
  })

  it('el texto se trata como TEXTO: ni se interpreta ni se ejecuta', () => {
    const veneno = '<script>alert(1)</script> MANTENIMIENTO DE CUBIERTA'
    const { fila: f } = validarFila(fila({ descripcion: veneno }))
    // Llega tal cual, acotado y sin espacios de más. Quien lo pinte tiene que
    // pintarlo como texto — este módulo no lo sanea ni finge haberlo saneado.
    expect(f!.objeto).toContain('MANTENIMIENTO DE CUBIERTA')
    expect(typeof f!.objeto).toBe('string')
  })

  it('los textos se acotan: un objeto de 50.000 letras no entra entero', () => {
    const { fila: f } = validarFila(fila({ descripcion: 'A'.repeat(50_000) }))
    expect(f!.objeto.length).toBeLessThanOrEqual(2000)
  })

  it('sin `referencia_sin_fase` se usa la referencia tal cual', () => {
    const { fila: f } = validarFila(fila({ referencia_sin_fase: undefined }))
    expect(f!.referencia_sin_fase).toBe('MC-100-2026 (Presentación de oferta)')
  })
})

describe('puerta · los dos identificadores y el puente', () => {
  it('el `CO1.NTC` se saca de la `url_proceso` que el radar sí guarda', () => {
    expect(noticeUidDeUrl(
      '/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.11389527&x=1',
    )).toBe('CO1.NTC.11389527')
    expect(noticeUidDeUrl('https://x/y?noticeUID=co1.ntc.42')).toBe('CO1.NTC.42')
  })

  it('una URL genérica o ausente no inventa identificador', () => {
    for (const u of [null, undefined, '', 'https://www.secop.gov.co/', 'CO1.REQ.1']) {
      expect(noticeUidDeUrl(u), String(u)).toBeNull()
    }
  })

  it('un proceso que YA está en la bandeja se reconoce por el puente', () => {
    const bandeja = indicePorNoticeUid([{
      id: 'secop_mc_100_2026_ab12cd34',
      numero_proceso: 'MC-100-2026',
      entidad: 'ALCALDIA DE CHIA',
      url_proceso: 'https://community.secop.gov.co/Public/Tendering/'
        + 'OpportunityDetail/Index?noticeUID=CO1.NTC.11408169',
      objeto: OBJ, estado: 'detectada',
    }])
    const p = planearLote(lote([fila()]), bandeja)
    expect(p.ya_estaban).toBe(1)
    expect(p.nuevos).toBe(0)
    expect(p.renglones[0].ya_estaba_en).toBe('secop_mc_100_2026_ab12cd34')
  })

  it('sin `url_proceso` el respaldo por entidad + referencia lo alcanza', () => {
    // Los documentos del radar anteriores a que se guardara `url_proceso` no
    // tienen de dónde sacar el NTC. Sin este respaldo se duplicarían todos.
    const bandeja = indicePorNoticeUid([{
      id: 'secop_viejo', numero_proceso: 'MC-100-2026',
      entidad: 'Alcaldía de Chía', url_proceso: null,
      objeto: OBJ, estado: 'detectada',
    }])
    const p = planearLote(lote([fila()]), bandeja)
    expect(p.ya_estaban).toBe(1)
    expect(p.renglones[0].motivo).toContain('entidad y número')
  })

  it('la clave de respaldo ignora tildes y mayúsculas', () => {
    expect(claveEntidadReferencia('Alcaldía de Chía', 'MC-100-2026'))
      .toBe(claveEntidadReferencia('ALCALDIA DE CHIA', 'mc 100 2026'))
  })

  it('un punto o un espacio al final del número NO es otro proceso', () => {
    // El par real del Radar vivo: `C_O.IP_001_2026` y `C_O.IP_001_2026.`, la
    // misma entidad y el mismo objeto, con un punto de más.
    const e = 'EMPRESA MUNICIPAL DE MAQUINARIA, TRANSPORTE Y SERVICIOS'
    const base = claveEntidadReferencia(e, 'C_O.IP_001_2026')
    for (const n of ['C_O.IP_001_2026.', 'C_O.IP_001_2026 ', 'C_O.IP_001_2026-', ' C_O.IP_001_2026']) {
      expect(claveEntidadReferencia(e, n), n).toBe(base)
    }
  })

  it('y el cruce de la bandeja los reconoce como el mismo', () => {
    const bandeja = indicePorNoticeUid([{
      id: 'viejo', numero_proceso: 'MC-100-2026.', entidad: 'ALCALDIA DE CHIA',
      url_proceso: null, objeto: OBJ, estado: 'detectada',
    }])
    const p = planearLote(lote([fila()]), bandeja)
    expect(p.ya_estaban).toBe(1)
    expect(p.renglones[0].ya_estaba_en).toBe('viejo')
  })

  it('DOS candidatos vivos del mismo proceso tampoco hacen nacer un tercero', () => {
    // Que la bandeja ya tenga un duplicado viejo no es razón para crear otro:
    // «no puede haber duplicados» (27-dic-2026) vale también acá. Antes este
    // caso iba a «Por verificar»; la regla de republicados lo reemplaza.
    const bandeja = indicePorNoticeUid([
      {
        id: 'a', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
        url_proceso: null, objeto: OBJ, estado: 'detectada',
      },
      {
        id: 'b', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
        url_proceso: null, objeto: OBJ, estado: 'detectada',
      },
    ])
    const p = planearLote(lote([fila()]), bandeja)
    expect(p.ya_estaban).toBe(1)
    expect(p.nuevos).toBe(0)
    expect(p.renglones[0].ya_estaba_en).toBe('a')
  })

  it('pero si los dos candidatos NO dicen lo mismo, va a verificar', () => {
    // El matiz que el relevo aceptó: refrescar uno de dos se acepta solo
    // cuando el objeto es idéntico. Si difieren, decide una persona.
    const bandeja = indicePorNoticeUid([
      {
        id: 'a', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
        url_proceso: null, objeto: OBJ, estado: 'detectada',
      },
      {
        id: 'b', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
        url_proceso: null, objeto: 'SUMINISTRO DE PAPELERIA', estado: 'detectada',
      },
    ])
    const p = planearLote(lote([fila()]), bandeja)
    expect(p.nuevos).toBe(0)
    expect(p.ya_estaban).toBe(0)
    expect(p.renglones[0].destino).toBe('por_verificar')
    expect(p.renglones[0].motivo).toContain('no es el mismo en todos')
  })

  it('con dos iguales la puerta lo DICE, pero no toca el otro documento', () => {
    // La puerta solo crea. Señalar el repetido es del radar, que mantiene la
    // colección; acá se dice en el renglón, que es lo que la persona ve.
    const bandeja = indicePorNoticeUid([
      {
        id: 'a', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
        url_proceso: null, objeto: OBJ, estado: 'detectada',
      },
      {
        id: 'b', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
        url_proceso: null, objeto: OBJ, estado: 'en_preparacion',
      },
    ])
    const p = planearLote(lote([fila()]), bandeja)
    expect(p.renglones[0].motivo).toContain('el radar señalará los repetidos')
    expect(p.renglones[0].ya_estaba_en).toBe('a')
  })

  it('el NTC manda sobre el respaldo cuando los dos hablan', () => {
    const bandeja = indicePorNoticeUid([
      {
        id: 'el_bueno', numero_proceso: 'OTRO-999', entidad: 'OTRA ENTIDAD',
        url_proceso: '?noticeUID=CO1.NTC.11408169',
        objeto: OBJ, estado: 'detectada',
      },
      {
        id: 'el_otro', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
        url_proceso: null, objeto: OBJ, estado: 'detectada',
      },
    ])
    const p = planearLote(lote([fila()]), bandeja)
    expect(p.renglones[0].ya_estaba_en).toBe('el_bueno')
  })
})

describe('puerta · el plan, fila por fila', () => {
  it('una licitación del oficio NACE', () => {
    const p = planearLote(lote([fila()]), BANDEJA_VACIA)
    expect(p.nuevos).toBe(1)
    expect(p.renglones[0].destino).toBe('nace')
    expect(p.renglones[0].motivo).toBeNull()
  })

  it('el filtro por objeto es EL MISMO del radar', () => {
    const p = planearLote(lote([
      fila({ descripcion: 'MANTENIMIENTO DE ASCENSORES DEL PALACIO MUNICIPAL' }),
    ]), BANDEJA_VACIA)
    expect(p.excluidos).toBe(1)
    expect(p.renglones[0].familia).toBe('ascensores')
    expect(p.renglones[0].motivo).toContain('ascensores')
  })

  it('la interventoría entra marcada, nunca excluida', () => {
    const p = planearLote(lote([
      fila({ descripcion: 'INTERVENTORIA AL MEJORAMIENTO DE LA MALLA VIAL DEL MUNICIPIO' }),
    ]), BANDEJA_VACIA)
    expect(p.nuevos).toBe(1)
    expect(p.renglones[0].es_interventoria).toBe(true)
  })

  it('el objeto ilegible va a verificar, no al Radar', () => {
    const p = planearLote(lote([fila({ descripcion: 'LICITACION PUBLICA' })]), BANDEJA_VACIA)
    expect(p.por_verificar).toBe(1)
    expect(p.nuevos).toBe(0)
  })

  it('bajo el piso de presupuesto se excluye, con la cifra en el motivo', () => {
    // La entidad de la fila es la Alcaldía de Chía: la zona SÍ se sabe
    // (Cundinamarca, piso $20M) y el motivo lo dice completo.
    const p = planearLote(lote([fila({ cuantia_cop: 12_000_000 })]), BANDEJA_VACIA)
    expect(p.excluidos).toBe(1)
    expect(p.renglones[0].motivo).toContain('piso de 20.000.000')
    expect(p.renglones[0].motivo).toContain('Cundinamarca')
    expect(p.renglones[0].motivo).toContain('12.000.000')
  })

  // ── EL PISO POR ZONA, EN UNA PUERTA QUE NO SABE LA ZONA (A0, 27-dic-2026) ──
  //
  // El radar aplica $20M o $80M según el departamento. El buscador público NO
  // publica el departamento: su tabla trae entidad, referencia, objeto, fase,
  // publicación, ofertas, cuantía y estado, y nada más. Así que la puerta solo
  // puede decidir sola en los dos extremos, y la banda del medio es de la
  // persona que revisa el plan.
  describe('A0 — los dos pisos y la banda de duda', () => {
    it('los dos pisos salen de PISO_POR_ZONA_COP, no de números a mano', () => {
      // Si mañana una zona cambia su piso, la banda se mueve sola. Este test
      // es el que impide que alguien «arregle» eso cableando 20 y 80.
      const pisos = Object.values(PISO_POR_ZONA_COP).filter(v => v > 0)
      expect(PISO_MINIMO_COP).toBe(Math.min(...pisos))
      expect(PISO_MAXIMO_COP).toBe(Math.max(...pisos))
      expect(PISO_MINIMO_COP).toBeLessThan(PISO_MAXIMO_COP)
    })

    it('bajo el piso MÁS BAJO se excluye: ninguna zona lo admitiría', () => {
      // SIN zona: una entidad del orden nacional no dice dónde queda nada.
      const p = planearLote(
        lote([fila({ cuantia_cop: PISO_MINIMO_COP - 1, entidad: SIN_LUGAR })]),
        BANDEJA_VACIA)
      expect(p.excluidos).toBe(1)
      expect(p.renglones[0].motivo).toContain('cualquier zona')
    })

    it('en la banda del medio SIN zona NO se excluye: va a «Por verificar»', () => {
      // $30M entra en Cundinamarca y no nace en Antioquia. Sin departamento,
      // excluirlo sería botar trabajo real y admitirlo sería crear un
      // documento que el radar nunca habría creado.
      const p = planearLote(
        lote([fila({ cuantia_cop: 30_000_000, entidad: SIN_LUGAR })]), BANDEJA_VACIA)
      expect(p.por_verificar).toBe(1)
      expect(p.excluidos).toBe(0)
      expect(p.nuevos).toBe(0)
      expect(p.renglones[0].motivo).toContain('No se pudo saber el departamento')
      expect(p.renglones[0].motivo).toContain('30.000.000')
    })

    it('el piso más bajo es INCLUSIVE, igual que en el radar', () => {
      // La asimetría de A0: el umbral MiPyme es estrictamente mayor, pero el
      // piso se dijo como «desde». Exactamente $20M no está bajo el piso —
      // sin zona queda en la banda de duda, que es otra cosa.
      const p = planearLote(
        lote([fila({ cuantia_cop: PISO_MINIMO_COP, entidad: SIN_LUGAR })]),
        BANDEJA_VACIA)
      expect(p.excluidos).toBe(0)
      expect(p.por_verificar).toBe(1)
    })

    it('desde el piso MÁS ALTO entra sin dudar: lo decide el objeto', () => {
      const p = planearLote(
        lote([fila({ cuantia_cop: PISO_MAXIMO_COP })]), BANDEJA_VACIA)
      expect(p.nuevos).toBe(1)
      expect(p.por_verificar).toBe(0)
    })

    it('con la zona conocida se aplica SU piso: $30M en Chía NACE', () => {
      // Lo que cambió el 27-dic-2026 (D). Antes toda la franja de $20 a $80
      // millones iba a «Por verificar» aunque el nombre de la entidad
      // dijera clarísimo dónde queda.
      const p = planearLote(lote([fila({ cuantia_cop: 30_000_000 })]), BANDEJA_VACIA)
      expect(p.nuevos).toBe(1)
      expect(p.por_verificar).toBe(0)
      expect(p.renglones[0].departamento).toBe('Cundinamarca')
    })

    it('los mismos $30M en Antioquia NO nacen: su piso es $80M', () => {
      const p = planearLote(
        lote([fila({ cuantia_cop: 30_000_000, entidad: 'MUNICIPIO DE TURBO' })]),
        BANDEJA_VACIA)
      expect(p.excluidos).toBe(1)
      expect(p.renglones[0].motivo).toContain('piso de 80.000.000')
      expect(p.renglones[0].motivo).toContain('Antioquia')
    })

    it('la ficha manda sobre la entidad', () => {
      // La dirección de ejecución dice dónde se hace el trabajo; el nombre de
      // la entidad, dónde queda la entidad. Con las dos, gana la primera.
      const p = planearLote(
        lote([fila({ cuantia_cop: 30_000_000 })]), BANDEJA_VACIA,
        { 'CO1.NTC.11408169': { direccion_ejecucion: 'Calle 50 # 10-20, Medellín' } },
      )
      expect(p.renglones[0].departamento).toBe('Antioquia')
    })

    it('una zona leída SOLO en la ficha no descarta sola: queda por verificar', () => {
      // El interruptor `LA_FICHA_DECIDE_EL_PISO` (82, 27-dic-2026): el lector
      // de fichas todavía no se ha comparado contra una ficha real, así que
      // una dirección mal leída no puede sacar un proceso en silencio.
      expect(LA_FICHA_DECIDE_EL_PISO).toBe(false)
      const p = planearLote(
        lote([fila({ cuantia_cop: 30_000_000 })]), BANDEJA_VACIA,
        { 'CO1.NTC.11408169': { direccion_ejecucion: 'Calle 50 # 10-20, Medellín' } },
      )
      expect(p.excluidos).toBe(0)
      expect(p.por_verificar).toBe(1)
      // Lo leído, a la vista de quien decide.
      expect(p.renglones[0].motivo).toContain('Calle 50 # 10-20, Medellín')
      expect(p.renglones[0].motivo).toContain('piso de 80.000.000')
    })

    it('pero una ficha que ADMITE sí decide: ahí nunca hubo duda', () => {
      const p = planearLote(
        lote([fila({ cuantia_cop: 120_000_000 })]), BANDEJA_VACIA,
        { 'CO1.NTC.11408169': { direccion_ejecucion: 'Calle 50 # 10-20, Medellín' } },
      )
      expect(p.nuevos).toBe(1)
      expect(p.renglones[0].departamento).toBe('Antioquia')
    })

    it('la zona del NOMBRE DE LA ENTIDAD sí descarta: ese camino está medido', () => {
      const p = planearLote(
        lote([fila({ cuantia_cop: 30_000_000, entidad: 'MUNICIPIO DE TURBO' })]),
        BANDEJA_VACIA)
      expect(p.excluidos).toBe(1)
      expect(p.renglones[0].motivo).toContain('del nombre de la entidad')
    })

    it('un lugar que está en varios departamentos no resuelve, y lo dice', () => {
      const p = planearLote(
        lote([fila({ cuantia_cop: 30_000_000, entidad: 'ALCALDIA DE ALBANIA' })]),
        BANDEJA_VACIA)
      expect(p.por_verificar).toBe(1)
      expect(p.renglones[0].motivo).toContain('varios departamentos')
    })

    it('las fichas se piden primero para la franja sin zona, de mayor a menor', () => {
      const p = planearLote(lote([
        fila({ id_secop: 'CO1.NTC.1', cuantia_cop: 25_000_000, entidad: SIN_LUGAR }),
        fila({ id_secop: 'CO1.NTC.2', cuantia_cop: 70_000_000, entidad: SIN_LUGAR }),
        // Con zona conocida no hace falta ficha: ya está decidido.
        fila({ id_secop: 'CO1.NTC.3', cuantia_cop: 30_000_000 }),
        // Por encima del piso más alto tampoco: entra en cualquier zona.
        fila({ id_secop: 'CO1.NTC.4', cuantia_cop: 900_000_000, entidad: SIN_LUGAR }),
      ]), BANDEJA_VACIA)
      expect(p.fichas_sugeridas).toEqual(['CO1.NTC.2', 'CO1.NTC.1'])
    })

    it('nunca pide más fichas de las que la extensión lee en un turno', () => {
      const p = planearLote(lote(
        Array.from({ length: 12 }, (_, i) => fila({
          id_secop: `CO1.NTC.${i}`, referencia_sin_fase: `MC-${i}-2026`,
          cuantia_cop: 21_000_000 + i, entidad: SIN_LUGAR,
        })),
      ), BANDEJA_VACIA)
      expect(p.por_verificar).toBe(12)
      expect(p.fichas_sugeridas).toHaveLength(MAX_FICHAS_TURNO)
    })

    it('el objeto manda ANTES que la cuantía: lo ajeno no va a verificar', () => {
      // Un proceso de vías de $30M es ajeno, y eso no depende de dónde esté.
      // Mandarlo a «Por verificar» sería pedirle a una persona que mire algo
      // que el filtro ya sabe descartar.
      const p = planearLote(
        lote([fila({ descripcion: 'MANTENIMIENTO DE LA MALLA VIAL DEL MUNICIPIO',
          cuantia_cop: 30_000_000 })]), BANDEJA_VACIA)
      expect(p.excluidos).toBe(1)
      expect(p.por_verificar).toBe(0)
    })
  })

  it('una cuantía AUSENTE no excluye: es lo normal en lo recién publicado', () => {
    const p = planearLote(lote([fila({ cuantia_cop: null })]), BANDEJA_VACIA)
    expect(p.nuevos).toBe(1)
  })

  it('sin identificador va a verificar: no hay cómo saber si ya estaba', () => {
    const p = planearLote(lote([fila({ id_secop: null })]), BANDEJA_VACIA)
    expect(p.por_verificar).toBe(1)
    expect(p.renglones[0].motivo).toContain('sin identificador')
  })

  it('«ya estaba» se decide ANTES de filtrar: lo existente no se rejuzga', () => {
    // Un documento vivo cuyo objeto hoy saldría por el filtro sigue siendo
    // «ya estaba», no «excluido»: el filtro decide NACIMIENTOS.
    const bandeja = indicePorNoticeUid([{
      id: 'ya', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
      url_proceso: '?noticeUID=CO1.NTC.11408169',
      objeto: 'MANTENIMIENTO DE ASCENSORES', estado: 'detectada',
    }])
    const p = planearLote(lote([
      fila({ descripcion: 'MANTENIMIENTO DE ASCENSORES' }),
    ]), bandeja)
    expect(p.ya_estaban).toBe(1)
    expect(p.excluidos).toBe(0)
  })

  it('la misma licitación hallada por DOS palabras cuenta una vez', () => {
    // La extensión manda duplicados a propósito, uno por palabra. El segundo
    // no es «ya estaba» —eso es de la bandeja— ni infla ninguna cifra.
    const p = planearLote(lote([
      fila({ palabra_origen: 'mantenimiento' }),
      fila({ palabra_origen: 'cubierta' }),
    ]), BANDEJA_VACIA)
    expect(p.leidos).toBe(2)
    expect(p.nuevos).toBe(1)
    expect(p.ya_estaban).toBe(0)
    expect(p.renglones).toHaveLength(1)
  })

  it('las filas malformadas se cuentan y no tumban el lote', () => {
    const p = planearLote(lote([
      fila(),
      null,
      'esto no es una fila',
      fila({ entidad: '', descripcion: '' }),
      fila({ id_secop: 'CO1.NTC.2', referencia_sin_fase: 'MC-200-2026' }),
    ]), BANDEJA_VACIA)
    expect(p.malformadas).toBe(3)
    expect(p.nuevos).toBe(2)
    expect(p.leidos).toBe(5)
  })
})

describe('puerta · el lote entero se rechaza, o no se rechaza', () => {
  it('sin lista de procesos no se recibe nada', () => {
    const p = planearLote({ turno_id: 't', procesos: 'muchos' }, BANDEJA_VACIA)
    expect(p.rechazado).toBe(true)
    expect(p.renglones).toEqual([])
    expect(p.resumen).toContain('No se recibió nada')
  })

  it('un lote por encima del tope se rechaza ENTERO, sin escribir a medias', () => {
    const muchas = Array.from({ length: MAX_FILAS_LOTE + 1 }, (_, i) =>
      fila({ id_secop: `CO1.NTC.${i + 1}` }))
    const p = planearLote(lote(muchas), BANDEJA_VACIA)
    expect(p.rechazado).toBe(true)
    expect(p.nuevos).toBe(0)
    expect(p.motivo_rechazo).toContain(String(MAX_FILAS_LOTE))
  })

  it('justo en el tope SÍ se procesa', () => {
    const justas = Array.from({ length: MAX_FILAS_LOTE }, (_, i) =>
      fila({ id_secop: `CO1.NTC.${i + 1}`, referencia_sin_fase: `MC-${i}-2026` }))
    const p = planearLote(lote(justas), BANDEJA_VACIA)
    expect(p.rechazado).toBe(false)
    expect(p.nuevos).toBe(MAX_FILAS_LOTE)
  })

  it('un lote vacío no es un error: es un turno sin novedades', () => {
    const p = planearLote(lote([]), BANDEJA_VACIA)
    expect(p.rechazado).toBe(false)
    expect(p.resumen).toContain('Leídos 0')
  })
})

describe('puerta · la frase que ve la persona', () => {
  it('dice exactamente lo que la instrucción pidió', () => {
    const bandeja = indicePorNoticeUid(
      Array.from({ length: 5 }, (_, i): DocExistente => ({
        id: `ya_${i}`, numero_proceso: `YA-${i}-2026`, entidad: 'ENTIDAD YA',
        url_proceso: `?noticeUID=CO1.NTC.${900 + i}`,
        objeto: OBJ, estado: 'detectada',
      })),
    )
    const filas: unknown[] = []
    for (let i = 0; i < 6; i++) {
      filas.push(fila({ id_secop: `CO1.NTC.${i + 1}`, referencia_sin_fase: `N-${i}` }))
    }
    for (let i = 0; i < 5; i++) {
      filas.push(fila({
        id_secop: `CO1.NTC.${900 + i}`, entidad: 'ENTIDAD YA',
        referencia_sin_fase: `YA-${i}-2026`,
      }))
    }
    for (let i = 0; i < 7; i++) {
      filas.push(fila({
        id_secop: `CO1.NTC.${500 + i}`, referencia_sin_fase: `EX-${i}`,
        descripcion: 'MANTENIMIENTO DE ASCENSORES',
      }))
    }
    for (let i = 0; i < 2; i++) {
      filas.push(fila({
        id_secop: `CO1.NTC.${700 + i}`, referencia_sin_fase: `PV-${i}`,
        descripcion: 'LICITACION PUBLICA',
      }))
    }
    const p = planearLote(lote(filas), bandeja)
    expect(p.resumen).toBe('Leídos 20: 6 nuevos, 5 ya estaban, 7 excluidos, 2 por verificar')
  })

  it('el singular se escribe en singular', () => {
    const p = planearLote(lote([fila()]), BANDEJA_VACIA)
    expect(p.resumen).toBe('Leídos 1: 1 nuevo, 0 ya estaban, 0 excluidos, 0 por verificar')
  })

  it('las ilegibles solo se nombran cuando las hay', () => {
    expect(planearLote(lote([fila()]), BANDEJA_VACIA).resumen).not.toContain('ilegible')
    expect(planearLote(lote([fila(), null]), BANDEJA_VACIA).resumen).toContain('1 ilegible')
  })

  it('los cinco cajones suman los renglones, y los renglones no superan lo leído', () => {
    const p = planearLote(lote([
      fila(), null, fila({ descripcion: 'MANTENIMIENTO DE ASCENSORES', id_secop: 'CO1.NTC.3' }),
      fila({ descripcion: 'LICITACION PUBLICA', id_secop: 'CO1.NTC.4' }),
      fila({ palabra_origen: 'otra' }),
    ]), BANDEJA_VACIA)
    expect(p.nuevos + p.ya_estaban + p.excluidos + p.por_verificar + p.malformadas)
      .toBe(p.renglones.length)
    expect(p.renglones.length).toBeLessThanOrEqual(p.leidos)
  })
})

// ── UN TURNO TRANQUILO NO ES UN TURNO ROTO (27-dic-2026) ──────────────────
//
// Antes, los tres casos se veían igual: un ámbar que confesaba no saber. Si
// todo se ve igual, un buscador roto pasa por un sábado sin publicaciones.
describe('turno sin novedades, turno roto y turno mudo', () => {
  const COBERTURA = [
    { palabra: 'mantenimiento', desde_iso: '2026-12-20T08:00:00-05:00', completa: true },
    { palabra: 'acueducto', desde_iso: '2026-12-13T08:00:00-05:00', completa: true },
  ]

  it('cero filas CON la bandera: sin novedades, y con la fecha cubierta', () => {
    const p = planearLote(
      lote([], { sin_novedades: true, cobertura: COBERTURA }), BANDEJA_VACIA)
    expect(p.rechazado).toBe(false)
    expect(p.sin_novedades).toBe(true)
    expect(p.falla).toBeNull()
    // La MÁS ATRÁS, que es desde donde se miró todo.
    expect(p.cubierto_desde_iso).toBe('2026-12-13T08:00:00-05:00')
  })

  it('cero filas por estructura cambiada: NO es sin novedades', () => {
    const p = planearLote(
      lote([], { ok: false, motivo: 'estructura_cambiada' }), BANDEJA_VACIA)
    expect(p.sin_novedades).toBe(false)
    expect(p.falla).toBe('estructura_cambiada')
  })

  it('cero filas sin ninguna señal: se queda en «no se sabe»', () => {
    // Una extensión vieja, o un lote recortado. Decir «no sé» es correcto
    // cuando de verdad no se sabe — por eso la bandera no se infiere.
    const p = planearLote(lote([]), BANDEJA_VACIA)
    expect(p.sin_novedades).toBe(false)
    expect(p.falla).toBeNull()
    expect(p.cubierto_desde_iso).toBeNull()
  })

  it('la bandera con filas adentro se ignora: gana el dato', () => {
    const p = planearLote(lote([fila()], { sin_novedades: true }), BANDEJA_VACIA)
    expect(p.leidos).toBe(1)
    expect(p.sin_novedades).toBe(false)
  })

  it('desdeDelLote aguanta una cobertura con basura adentro', () => {
    expect(desdeDelLote({ cobertura: 'no es una lista' })).toBeNull()
    expect(desdeDelLote({ cobertura: [null, 7, { desde_iso: 5 }] })).toBeNull()
    expect(desdeDelLote({ cobertura: [{ desde_iso: '2026-01-02T00:00:00-05:00' }] }))
      .toBe('2026-01-02T00:00:00-05:00')
  })
})

describe('puerta · las fichas que la extensión leyó', () => {
  // El mensaje viene de afuera: lo que se prueba es lo torcido.

  it('arma el mapa por identificador del aviso', () => {
    const m = fichasDelMensaje({
      fichas: [
        { id_secop: 'CO1.NTC.1', direccion_ejecucion: 'Calle 6 No. 2-10, Gachancipá' },
        { id_secop: 'CO1.NTC.2', direccion_ejecucion: null },
      ],
    })
    expect(m['CO1.NTC.1'].direccion_ejecucion).toBe('Calle 6 No. 2-10, Gachancipá')
    expect(m['CO1.NTC.2'].direccion_ejecucion).toBeNull()
  })

  it('descarta en silencio lo que no tiene la forma del contrato', () => {
    const m = fichasDelMensaje({
      fichas: [
        null, 'no soy un objeto', 42,
        { direccion_ejecucion: 'sin identificador' },
        { id_secop: '', direccion_ejecucion: 'identificador vacío' },
        { id_secop: 'CO1.NTC.3', direccion_ejecucion: { calle: 'un objeto' } },
      ],
    })
    expect(Object.keys(m)).toEqual(['CO1.NTC.3'])
    // Una dirección que no es texto vale «no se sabe», no un texto inventado.
    expect(m['CO1.NTC.3'].direccion_ejecucion).toBeNull()
  })

  it('un mensaje sin fichas da un mapa vacío, no un error', () => {
    for (const d of [{}, { fichas: null }, { fichas: 'nada' }, { fichas: [] }]) {
      expect(fichasDelMensaje(d)).toEqual({})
    }
  })

  it('con el mapa vacío, planearLote se comporta igual que sin fichas', () => {
    const l = lote([fila({ cuantia_cop: 30_000_000, entidad: SIN_LUGAR })])
    expect(planearLote(l, BANDEJA_VACIA, fichasDelMensaje({})))
      .toEqual(planearLote(l, BANDEJA_VACIA))
  })
})
