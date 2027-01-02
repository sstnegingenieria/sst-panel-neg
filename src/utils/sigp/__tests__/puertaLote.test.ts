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
  PISO_MINIMO_COP, MAX_FICHAS_TURNO, PIDE_COTIZACION, fechasPorActualizar,
  desdeDelLote, fichasDelMensaje,
  type DocExistente, type LoteCrudo, type FichasLeidas, type IndiceBandeja,
} from '../puertaLote'
import { PISO_POR_ZONA_COP, umbralMipyme } from '../semaforo'

/** El reloj de las pruebas, fijo: el plazo y el umbral dependen del día. */
const AHORA = new Date('2026-12-29T22:12:00-05:00')
const UMBRAL = umbralMipyme(2026).valor

function planear(l: LoteCrudo, b: IndiceBandeja, f: FichasLeidas = {}) {
  return planearLote(l, b, f, AHORA)
}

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
    ofertas_desde_iso: '2027-01-15T12:00:00-05:00',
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
    const p = planear(lote([fila()]), bandeja)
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
    const p = planear(lote([fila()]), bandeja)
    expect(p.ya_estaban).toBe(1)
    expect(p.renglones[0].motivo).toContain('ya está en la bandeja')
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
    const p = planear(lote([fila()]), bandeja)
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
    const p = planear(lote([fila()]), bandeja)
    expect(p.ya_estaban).toBe(1)
    expect(p.nuevos).toBe(0)
    expect(p.renglones[0].ya_estaba_en).toBe('a')
  })

  it('aunque los dos candidatos NO digan lo mismo, «ya estaba»: no se duplica', () => {
    const doc = (id: string, objeto: string, estado: DocExistente['estado']) => ({
      id, numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
      url_proceso: null, objeto, estado,
    })
    const p = planear(lote([fila()]), indicePorNoticeUid([
      doc('a', 'SUMINISTRO DE PAPELERIA', 'detectada'),
      doc('b', OBJ, 'en_preparacion'),
    ]))
    expect(p.nuevos).toBe(0)
    expect(p.ya_estaban).toBe(1)
    // Manda el vivo que dice lo mismo, y se avisa que hay más.
    expect(p.renglones[0].ya_estaba_en).toBe('b')
    expect(p.renglones[0].motivo).toContain('hay 2 con esa entidad y ese número')
  })

  it('mismo número con otro objeto: «ya estaba», y lo dice', () => {
    const p = planear(lote([fila()]), indicePorNoticeUid([{
      id: 'a', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
      url_proceso: null, objeto: 'SUMINISTRO DE PAPELERIA', estado: 'detectada',
    }]))
    expect(p.ya_estaban).toBe(1)
    expect(p.renglones[0].motivo).toContain('el objeto no dice lo mismo')
  })

  it('el objeto guardado con la fase entre paréntesis es el mismo objeto', () => {
    // Así los escribe el radar, y por eso salían como «posible duplicado» de
    // su propio número.
    const p = planear(lote([fila()]), indicePorNoticeUid([{
      id: 'radar', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
      url_proceso: null, objeto: `${OBJ} (Manifestación de interés (Menor Cuantía))`,
      estado: 'detectada',
    }]))
    expect(p.nuevos).toBe(0)
    expect(p.ya_estaban).toBe(1)
    expect(p.renglones[0].motivo).not.toContain('el objeto no dice lo mismo')
  })

  it.each([
    ['descartada', 'descartado'],
    ['perdida', 'cerrado'],
  ] as const)('estando %s tampoco nace de nuevo', (estado, palabra) => {
    const p = planear(lote([fila()]), indicePorNoticeUid([{
      id: 'viejo', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
      url_proceso: null, objeto: OBJ, estado,
    }]))
    expect(p.nuevos).toBe(0)
    expect(p.ya_estaban).toBe(1)
    expect(p.renglones[0].motivo).toContain(palabra)
  })

  it('vencido y con plazo nuevo: lo dice, propone retomarlo y corre la fecha', () => {
    const p = planear(lote([fila()]), indicePorNoticeUid([{
      id: 'v', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
      url_proceso: null, objeto: OBJ, estado: 'detectada',
      cierre_iso: '2026-12-01T15:00:00.000Z',
    }]))
    expect(p.renglones[0].motivo).toContain('vencido')
    expect(p.renglones[0].motivo).toContain('vuelve a tener plazo')
    expect(p.renglones[0].motivo).toContain('15 de enero de 2027')
    expect(fechasPorActualizar(p)).toEqual([
      { id: 'v', ahora: '2027-01-15T17:00:00.000Z' },
    ])
  })

  it('un plazo ANTERIOR al guardado se muestra y no se escribe', () => {
    const p = planear(lote([fila()]), indicePorNoticeUid([{
      id: 'v', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
      url_proceso: null, objeto: OBJ, estado: 'detectada',
      cierre_iso: '2027-02-01T15:00:00.000Z',
    }]))
    expect(p.renglones[0].motivo).toContain('no se cambia')
    expect(fechasPorActualizar(p)).toEqual([])
  })

  it('el mismo plazo no es una novedad', () => {
    const p = planear(lote([fila()]), indicePorNoticeUid([{
      id: 'v', numero_proceso: 'MC-100-2026', entidad: 'ALCALDIA DE CHIA',
      url_proceso: null, objeto: OBJ, estado: 'detectada',
      cierre_iso: '2027-01-15T17:00:00.000Z',
    }]))
    expect(fechasPorActualizar(p)).toEqual([])
    expect(p.renglones[0].fecha_nueva).toBeNull()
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
    const p = planear(lote([fila()]), bandeja)
    expect(p.renglones[0].ya_estaba_en).toBe('el_bueno')
  })
})

describe('puerta · el plan, fila por fila', () => {
  it('una licitación del oficio NACE', () => {
    const p = planear(lote([fila()]), BANDEJA_VACIA)
    expect(p.nuevos).toBe(1)
    expect(p.renglones[0].destino).toBe('nace')
    expect(p.renglones[0].motivo).toBeNull()
  })

  it('el filtro por objeto es EL MISMO del radar', () => {
    const p = planear(lote([
      fila({ descripcion: 'MANTENIMIENTO DE ASCENSORES DEL PALACIO MUNICIPAL' }),
    ]), BANDEJA_VACIA)
    expect(p.excluidos).toBe(1)
    expect(p.renglones[0].familia).toBe('ascensores')
    expect(p.renglones[0].motivo).toContain('ascensores')
  })

  it('la interventoría entra marcada, nunca excluida', () => {
    const p = planear(lote([
      fila({ descripcion: 'INTERVENTORIA A LAS OBRAS DE LA PLAZA DE MERCADO' }),
    ]), BANDEJA_VACIA)
    expect(p.nuevos).toBe(1)
    expect(p.renglones[0].es_interventoria).toBe(true)
  })

  it('la interventoría de vías sale, marcada como interventoría', () => {
    const p = planear(lote([
      fila({ descripcion: 'INTERVENTORIA AL MEJORAMIENTO DE LA MALLA VIAL DEL MUNICIPIO' }),
    ]), BANDEJA_VACIA)
    expect(p.nuevos).toBe(0)
    expect(p.excluidos).toBe(1)
    expect(p.renglones[0].es_interventoria).toBe(true)
  })

  it('el objeto ilegible va a verificar, no al Radar', () => {
    const p = planear(lote([fila({ descripcion: 'LICITACION PUBLICA' })]), BANDEJA_VACIA)
    expect(p.por_verificar).toBe(1)
    expect(p.nuevos).toBe(0)
  })

  it('bajo el piso de presupuesto se excluye, con la cifra en el motivo', () => {
    // La entidad de la fila es la Alcaldía de Chía: la zona SÍ se sabe
    // (Cundinamarca, piso $20M) y el motivo lo dice completo.
    const p = planear(lote([fila({ cuantia_cop: 12_000_000 })]), BANDEJA_VACIA)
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
    it('el piso mínimo sale de PISO_POR_ZONA_COP, no de un número a mano', () => {
      // Si mañana una zona cambia su piso, la banda se mueve sola. Este test
      // es el que impide que alguien «arregle» eso cableando 20 y 80.
      const pisos = Object.values(PISO_POR_ZONA_COP).filter(v => v > 0)
      expect(PISO_MINIMO_COP).toBe(Math.min(...pisos))
    })

    it('bajo el piso MÁS BAJO se excluye: ninguna zona lo admitiría', () => {
      // SIN zona: una entidad del orden nacional no dice dónde queda nada.
      const p = planear(
        lote([fila({ cuantia_cop: PISO_MINIMO_COP - 1, entidad: SIN_LUGAR })]),
        BANDEJA_VACIA)
      expect(p.excluidos).toBe(1)
      expect(p.renglones[0].motivo).toContain('cualquier zona')
    })

    it('en la banda del medio SIN zona NO se excluye: va a «Por verificar»', () => {
      // $30M entra en Cundinamarca y no nace en Antioquia. Sin departamento,
      // excluirlo sería botar trabajo real y admitirlo sería crear un
      // documento que el radar nunca habría creado.
      const p = planear(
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
      const p = planear(
        lote([fila({ cuantia_cop: PISO_MINIMO_COP, entidad: SIN_LUGAR })]),
        BANDEJA_VACIA)
      expect(p.excluidos).toBe(0)
      expect(p.por_verificar).toBe(1)
    })

    it('sin zona, la duda llega hasta el umbral MiPyme y no hasta $80M', () => {
      const de = (cuantia_cop: number) => planear(
        lote([fila({ cuantia_cop, entidad: SIN_LUGAR })]), BANDEJA_VACIA)
      expect(de(80_000_000).por_verificar).toBe(1)
      expect(de(UMBRAL).por_verificar).toBe(1)
      expect(de(UMBRAL + 1).nuevos).toBe(1)
    })

    it('en el resto del país hay que SUPERAR el umbral', () => {
      const de = (cuantia_cop: number | null) => planear(
        lote([fila({ cuantia_cop, entidad: 'MUNICIPIO DE PASTO' })]), BANDEJA_VACIA)
      expect(de(UMBRAL).excluidos).toBe(1)
      expect(de(UMBRAL).renglones[0].motivo).toContain('umbral MiPyme')
      expect(de(UMBRAL + 1).nuevos).toBe(1)
      expect(de(null).por_verificar).toBe(1)
    })


    it('con la zona conocida se aplica SU piso: $30M en Chía NACE', () => {
      // Lo que cambió el 27-dic-2026 (D). Antes toda la franja de $20 a $80
      // millones iba a «Por verificar» aunque el nombre de la entidad
      // dijera clarísimo dónde queda.
      const p = planear(lote([fila({ cuantia_cop: 30_000_000 })]), BANDEJA_VACIA)
      expect(p.nuevos).toBe(1)
      expect(p.por_verificar).toBe(0)
      expect(p.renglones[0].departamento).toBe('Cundinamarca')
    })

    it('los mismos $30M en Antioquia NO nacen: su piso es $80M', () => {
      const p = planear(
        lote([fila({ cuantia_cop: 30_000_000, entidad: 'MUNICIPIO DE TURBO' })]),
        BANDEJA_VACIA)
      expect(p.excluidos).toBe(1)
      expect(p.renglones[0].motivo).toContain('piso de 80.000.000')
      expect(p.renglones[0].motivo).toContain('Antioquia')
    })

    it('la dirección de la ficha va de última: suele ser la sede', () => {
      const medellin = {
        'CO1.NTC.11408169': { direccion_ejecucion: 'Calle 50 # 10-20, Medellín' },
      }
      // Con la entidad clara, la ficha no la contradice.
      const conEntidad = planear(
        lote([fila({ cuantia_cop: 30_000_000 })]), BANDEJA_VACIA, medellin)
      expect(conEntidad.renglones[0].departamento).toBe('Cundinamarca')
      // Sola, no decide: ni descarta ni admite hasta el umbral.
      for (const cuantia_cop of [30_000_000, 120_000_000]) {
        const p = planear(lote([fila({ cuantia_cop, entidad: SIN_LUGAR })]),
          BANDEJA_VACIA, medellin)
        expect(p.por_verificar).toBe(1)
        expect(p.renglones[0].motivo).toContain('Calle 50 # 10-20, Medellín')
        expect(p.renglones[0].motivo).toContain('sede')
      }
    })

    it('el lugar del OBJETO manda sobre la entidad y sobre la ficha', () => {
      const p = planear(lote([fila({
        cuantia_cop: 300_000_000, entidad: 'ALCALDIA DE CHIA',
        descripcion: 'MANTENIMIENTO DE LA SEDE DEL MUNICIPIO DE PASTO, NARIÑO',
      })]), BANDEJA_VACIA)
      expect(p.excluidos).toBe(1)
      expect(p.renglones[0].motivo).toContain('Nariño')
      expect(p.renglones[0].motivo).toContain('leído en el objeto')
    })

    it('la zona del NOMBRE DE LA ENTIDAD sí descarta: ese camino está medido', () => {
      const p = planear(
        lote([fila({ cuantia_cop: 30_000_000, entidad: 'MUNICIPIO DE TURBO' })]),
        BANDEJA_VACIA)
      expect(p.excluidos).toBe(1)
      expect(p.renglones[0].motivo).toContain('leído en el nombre de la entidad')
    })

    it('un lugar que está en varios departamentos no resuelve, y lo dice', () => {
      const p = planear(
        lote([fila({ cuantia_cop: 30_000_000, entidad: 'ALCALDIA DE ALBANIA' })]),
        BANDEJA_VACIA)
      expect(p.por_verificar).toBe(1)
      expect(p.renglones[0].motivo).toContain('varios departamentos')
    })

    it('las fichas: primero la franja sin zona; la cuantía no adelanta a nadie', () => {
      const otra = (n: number, extra: Record<string, unknown>) => fila({
        id_secop: `CO1.NTC.${n}`, referencia_sin_fase: `MC-${n}-2026`, ...extra,
      })
      const p = planear(lote([
        otra(1, { cuantia_cop: 25_000_000, entidad: SIN_LUGAR }),
        otra(2, { cuantia_cop: 70_000_000, entidad: SIN_LUGAR }),
        otra(3, { cuantia_cop: 30_000_000 }),
        otra(4, { cuantia_cop: 900_000_000, entidad: SIN_LUGAR }),
        // Sin plazo abierto no se gasta una ficha.
        otra(5, { cuantia_cop: 600_000_000, ofertas_desde_iso: null }),
      ]), BANDEJA_VACIA)
      expect(p.fichas_sugeridas).toEqual(
        ['CO1.NTC.1', 'CO1.NTC.2', 'CO1.NTC.3', 'CO1.NTC.4'])
    })

    it('entre los nuevos van primero los de menor cuantía y los que cierran antes', () => {
      const otra = (n: number, referencia: string, cierra: string, cuantia_cop: number) => fila({
        id_secop: `CO1.NTC.${n}`, referencia, referencia_sin_fase: referencia,
        ofertas_desde_iso: `${cierra}T12:00:00-05:00`, cuantia_cop,
      })
      const p = planear(lote([
        otra(1, 'LP-001-2026', '2027-01-30', 900_000_000),
        otra(2, 'LP-002-2026', '2027-01-12', 400_000_000),
        otra(3, 'PN DIEPO SA MC 003 2027', '2027-01-28', 195_000_000),
        otra(4, 'SAMC-026-2026', '2027-01-20', 497_000_000),
      ]), BANDEJA_VACIA)
      expect(p.fichas_sugeridas).toEqual(
        ['CO1.NTC.4', 'CO1.NTC.3', 'CO1.NTC.2', 'CO1.NTC.1'])
    })

    describe('la solicitud de cotización', () => {
      const sip = (extra: Record<string, unknown> = {}) => fila({
        referencia: 'PN MECUC SIP 005 2027', referencia_sin_fase: 'PN MECUC SIP 005 2027',
        entidad: 'POLICIA METROPOLITANA DE CUCUTA', cuantia_cop: null,
        descripcion: 'MANTENIMIENTO DE TORRES DE COMUNICACIÓN', ...extra,
      })

      it.each([
        ['por la referencia SIP sin cuantía', sip()],
        ['por «cotización» en la referencia', sip({
          referencia_sin_fase: 'SOLICITUD DE COTIZACIÓN 0107-2026',
          referencia: 'SOLICITUD DE COTIZACIÓN 0107-2026', entidad: SIN_LUGAR,
          descripcion: 'MANTENIMIENTO DEL CABLEADO DE LA SECRETARÍA DE HACIENDA',
        })],
      ])('%s va a «Por verificar» con su motivo', (_n, f) => {
        const p = planear(lote([f]), BANDEJA_VACIA)
        expect(p.por_verificar).toBe(1)
        expect(p.renglones[0].motivo).toBe(PIDE_COTIZACION)
        expect(p.fichas_sugeridas).toEqual([])
      })

      it('la ficha también la delata, aunque la referencia no diga nada', () => {
        const p = planear(lote([sip({ referencia: '2452026', referencia_sin_fase: '2452026' })]),
          BANDEJA_VACIA,
          { 'CO1.NTC.11408169': {
            direccion_ejecucion: null,
            tipo_proceso: 'Solicitud de información a los Proveedores',
          } })
        expect(p.renglones[0].motivo).toBe(PIDE_COTIZACION)
      })

      it('«SIP» con cuantía es un proceso, no una solicitud', () => {
        const p = planear(lote([sip({
          referencia: 'CMA-SIP-009-2026', referencia_sin_fase: 'CMA-SIP-009-2026',
          entidad: 'ALCALDIA DE CHIA', cuantia_cop: 85_000_000,
        })]), BANDEJA_VACIA)
        expect(p.nuevos).toBe(1)
      })

      it('lo ajeno sigue saliendo aunque sea una cotización', () => {
        const p = planear(lote([sip({
          descripcion: 'ADQUISICIÓN DE EQUIPOS AIRES ACONDICIONADOS PARA LA POLICÍA',
        })]), BANDEJA_VACIA)
        expect(p.excluidos).toBe(1)
      })
    })

    it('nunca pide más fichas de las que la extensión lee en un turno', () => {
      const p = planear(lote(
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
      const p = planear(
        lote([fila({ descripcion: 'MANTENIMIENTO DE LA MALLA VIAL DEL MUNICIPIO',
          cuantia_cop: 30_000_000 })]), BANDEJA_VACIA)
      expect(p.excluidos).toBe(1)
      expect(p.por_verificar).toBe(0)
    })
  })

  it('una cuantía AUSENTE no excluye: es lo normal en lo recién publicado', () => {
    const p = planear(lote([fila({ cuantia_cop: null })]), BANDEJA_VACIA)
    expect(p.nuevos).toBe(1)
  })

  it('sin identificador va a verificar: no hay cómo saber si ya estaba', () => {
    const p = planear(lote([fila({ id_secop: null })]), BANDEJA_VACIA)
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
    const p = planear(lote([
      fila({ descripcion: 'MANTENIMIENTO DE ASCENSORES' }),
    ]), bandeja)
    expect(p.ya_estaban).toBe(1)
    expect(p.excluidos).toBe(0)
  })

  it('la misma licitación hallada por DOS palabras cuenta una vez', () => {
    // La extensión manda duplicados a propósito, uno por palabra. El segundo
    // no es «ya estaba» —eso es de la bandeja— ni infla ninguna cifra.
    const p = planear(lote([
      fila({ palabra_origen: 'mantenimiento' }),
      fila({ palabra_origen: 'cubierta' }),
    ]), BANDEJA_VACIA)
    expect(p.leidos).toBe(2)
    expect(p.nuevos).toBe(1)
    expect(p.ya_estaban).toBe(0)
    expect(p.repetidos).toBe(1)
    expect(p.renglones).toHaveLength(1)
    expect(p.resumen).toContain('1 repetido entre palabras')
  })

  it('el mismo número en dos avisos cuenta una vez, y gana el abierto', () => {
    const p = planear(lote([
      fila({ id_secop: 'CO1.NTC.1', ofertas_desde_iso: null }),
      fila({ id_secop: 'CO1.NTC.2' }),
    ]), BANDEJA_VACIA)
    expect(p.repetidos).toBe(1)
    expect(p.nuevos).toBe(1)
    expect(p.renglones[0].fila?.notice_uid).toBe('CO1.NTC.2')
  })

  it('las filas malformadas se cuentan y no tumban el lote', () => {
    const p = planear(lote([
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

describe('puerta · solo entra lo que todavía recibe ofertas', () => {
  it.each([
    ['sin fecha', null],
    ['vencida', '2026-12-29T10:00:00-05:00'],
  ])('%s: excluido por falta de plazo abierto', (_, ofertas_desde_iso) => {
    const p = planear(lote([fila({ ofertas_desde_iso })]), BANDEJA_VACIA)
    expect(p.excluidos).toBe(1)
    expect(p.renglones[0].motivo).toContain('sin plazo de ofertas abierto')
  })

  it('una fecha rara vale «sin fecha», y queda contada', () => {
    const p = planear(lote([fila({ ofertas_desde_iso: '-' })]), BANDEJA_VACIA)
    expect(p.excluidos).toBe(1)
    expect(p.renglones[0].campos_descartados).toContain('ofertas_desde_iso')
  })

  it.each([
    [{ adjudicado: true }, 'adjudicó'],
    [{ contrato_firmado: true }, 'firmado'],
  ])('la ficha con %o lo saca de los nuevos', (extra, palabra) => {
    const p = planear(lote([fila()]), BANDEJA_VACIA,
      { 'CO1.NTC.11408169': { direccion_ejecucion: null, ...extra } })
    expect(p.nuevos).toBe(0)
    expect(p.excluidos).toBe(1)
    expect(p.renglones[0].motivo).toContain(palabra)
  })

  it('el nombre del adjudicado no viaja, aunque el mensaje lo traiga', () => {
    const m = fichasDelMensaje({ fichas: [{
      id_secop: 'CO1.NTC.1', adjudicado: true, proveedor_adjudicado: 'ALGUIEN SAS',
    }] })
    expect(JSON.stringify(m)).not.toContain('ALGUIEN')
  })
})

describe('puerta · el lote entero se rechaza, o no se rechaza', () => {
  it('sin lista de procesos no se recibe nada', () => {
    const p = planear({ turno_id: 't', procesos: 'muchos' }, BANDEJA_VACIA)
    expect(p.rechazado).toBe(true)
    expect(p.renglones).toEqual([])
    expect(p.resumen).toContain('No se recibió nada')
  })

  it('un lote por encima del tope se rechaza ENTERO, sin escribir a medias', () => {
    const muchas = Array.from({ length: MAX_FILAS_LOTE + 1 }, (_, i) =>
      fila({ id_secop: `CO1.NTC.${i + 1}` }))
    const p = planear(lote(muchas), BANDEJA_VACIA)
    expect(p.rechazado).toBe(true)
    expect(p.nuevos).toBe(0)
    expect(p.motivo_rechazo).toContain(String(MAX_FILAS_LOTE))
  })

  it('justo en el tope SÍ se procesa', () => {
    const justas = Array.from({ length: MAX_FILAS_LOTE }, (_, i) =>
      fila({ id_secop: `CO1.NTC.${i + 1}`, referencia_sin_fase: `MC-${i}-2026` }))
    const p = planear(lote(justas), BANDEJA_VACIA)
    expect(p.rechazado).toBe(false)
    expect(p.nuevos).toBe(MAX_FILAS_LOTE)
  })

  it('un lote vacío no es un error: es un turno sin novedades', () => {
    const p = planear(lote([]), BANDEJA_VACIA)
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
    const p = planear(lote(filas), bandeja)
    expect(p.resumen).toBe('Leídos 20: 6 nuevos, 5 ya estaban, 7 excluidos, 2 por verificar')
  })

  it('el singular se escribe en singular', () => {
    const p = planear(lote([fila()]), BANDEJA_VACIA)
    expect(p.resumen).toBe('Leídos 1: 1 nuevo, 0 ya estaban, 0 excluidos, 0 por verificar')
  })

  it('las ilegibles solo se nombran cuando las hay', () => {
    expect(planear(lote([fila()]), BANDEJA_VACIA).resumen).not.toContain('ilegible')
    expect(planear(lote([fila(), null]), BANDEJA_VACIA).resumen).toContain('1 ilegible')
  })

  it('los cinco cajones suman los renglones, y los renglones no superan lo leído', () => {
    const p = planear(lote([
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
    const p = planear(
      lote([], { sin_novedades: true, cobertura: COBERTURA }), BANDEJA_VACIA)
    expect(p.rechazado).toBe(false)
    expect(p.sin_novedades).toBe(true)
    expect(p.falla).toBeNull()
    // La MÁS ATRÁS, que es desde donde se miró todo.
    expect(p.cubierto_desde_iso).toBe('2026-12-13T08:00:00-05:00')
  })

  it('cero filas por estructura cambiada: NO es sin novedades', () => {
    const p = planear(
      lote([], { ok: false, motivo: 'estructura_cambiada' }), BANDEJA_VACIA)
    expect(p.sin_novedades).toBe(false)
    expect(p.falla).toBe('estructura_cambiada')
  })

  it('cero filas sin ninguna señal: se queda en «no se sabe»', () => {
    // Una extensión vieja, o un lote recortado. Decir «no sé» es correcto
    // cuando de verdad no se sabe — por eso la bandera no se infiere.
    const p = planear(lote([]), BANDEJA_VACIA)
    expect(p.sin_novedades).toBe(false)
    expect(p.falla).toBeNull()
    expect(p.cubierto_desde_iso).toBeNull()
  })

  it('la bandera con filas adentro se ignora: gana el dato', () => {
    const p = planear(lote([fila()], { sin_novedades: true }), BANDEJA_VACIA)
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
    expect(planear(l, BANDEJA_VACIA, fichasDelMensaje({})))
      .toEqual(planear(l, BANDEJA_VACIA))
  })
})
