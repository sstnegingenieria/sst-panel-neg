// src/types/formulario.ts

// ── Tipos ────────────────────────────────────────────────────────────────────

export interface RevisionSST {
  estado: 'pendiente' | 'aprobado' | 'rechazado'
  observacion?: string
  revisado_por?: string
  fecha_revision?: string
}

export interface Formulario {
  id: string
  tipo: string
  uid_creador: string
  obraId: string            // NUEVO — id de la obra (raw.obra_id)
  proyecto: string          // nombre de la obra (raw.obra_nombre)
  fecha: string
  responsable: string
  ciudad?: string
  direccion?: string
  codigo_formato: string
  version?: string
  fecha_modificacion?: string
  timestamp_creacion: string
  campos_dinamicos: Record<string, unknown>
  fotos_urls?: string[]
  firmas_urls?: Record<string, string>
  pdf_url?: string
  /** Permisos con dos documentos (app parche #7); ausentes en los anteriores. */
  pdf_apertura_url?: string
  pdf_cierre_url?: string
  /** true si hay `fecha_cierre_servidor`: la app la escribe tras subir el PDF del cierre. */
  cierre_subido?: boolean
  /** Permiso completo en un solo PDF (lo escribe la función `unificarPdfPermiso`). */
  pdf_unificado_url?: string
  pdf_unificado_sha256?: string
  unificacion?: Unificacion
  estado_sync?: string
  revision_sst?: RevisionSST
  descargado_sst?: boolean
  fecha_descarga?: string
  ubicacion?: { latitud: number; longitud: number }
}

/** Resumen de `formularios/{id}.unificacion`. */
export interface Unificacion {
  estado: 'ok' | 'revisar'
  motivo?: string
  /** Apertura que entró en el unificado: la original, que puede no ser la vigente. */
  aperturaUrl?: string
  /** `pdf_apertura_url` y `pdf_cierre_url` cuando se evaluó. */
  aperturaVigenteUrl?: string
  cierreUrl?: string
  /** Se dejó fuera un documento refirmado o que no consta anterior al cierre. */
  aperturaDescartada: boolean
  /** Por qué el unificado que se conserva puede no estar al día (`aviso.motivo`). */
  aviso?: string
}

// ── Normalizador ─────────────────────────────────────────────────────────────

type FirestoreTimestamp = { toDate: () => Date }

export function normalizarDoc(id: string, raw: Record<string, unknown>): Formulario {
  const fechaRaw = raw.fecha_creacion as FirestoreTimestamp | string | null | undefined
  const timestamp_creacion: string = fechaRaw
    ? (typeof fechaRaw === 'string'
        ? fechaRaw
        : (fechaRaw.toDate?.()?.toISOString() ?? ''))
    : ''

  const data = (raw.data as Record<string, unknown>) ?? {}

  return {
    id,
    tipo:               (raw.tipo              as string) ?? '',
    uid_creador:        (raw.user_id           as string) ?? '',
    obraId:             (raw.obra_id           as string) ?? '',
    proyecto:           (raw.obra_nombre       as string) ?? '',
    fecha:              timestamp_creacion,
    responsable:        (data.responsable      as string) ?? (raw.user_nombre as string) ?? '',
    ciudad:             (data.ciudad           as string) ?? '',
    direccion:          (data.direccion        as string) ?? '',
    codigo_formato:     (data.numero_formulario as string) ?? '',
    version:            '',
    fecha_modificacion: '',
    timestamp_creacion,
    campos_dinamicos:   data,
    fotos_urls:         [],
    firmas_urls:        {},
    pdf_url:            (raw.pdf_url           as string) ?? undefined,
    pdf_apertura_url:   textoNoVacio(raw.pdf_apertura_url),
    pdf_cierre_url:     textoNoVacio(raw.pdf_cierre_url),
    cierre_subido:      raw.fecha_cierre_servidor != null,
    pdf_unificado_url:  textoNoVacio(raw.pdf_unificado_url),
    pdf_unificado_sha256: textoNoVacio(raw.pdf_unificado_sha256),
    unificacion:        unificacionDe(raw.unificacion),
    estado_sync:        '',
    revision_sst:       raw.revision_sst       as RevisionSST | undefined,
    descargado_sst:     (raw.descargado_sst    as boolean)  ?? false,
    fecha_descarga:     (raw.fecha_descarga    as string)   ?? undefined,
    ubicacion:          (raw.ubicacion as { latitud: number; longitud: number } | null | undefined) ?? undefined,
  }
}

// ── Labels y colores por tipo ────────────────────────────────────────────────

export const TIPO_LABELS: Record<string, string> = {
  preoperacional:          'Preoperacional',
  ats:                     'ATS',
  charla:                  'Charla 5 min',
  permiso_alturas:         'Permiso Alturas',
  permiso_caliente:        'Permiso Caliente',
  inspeccion_herramientas: 'Insp. Herramientas',
  inspeccion_epp:          'Insp. EPP',
  inspeccion_escaleras:    'Insp. Escaleras',
  inspeccion_arnes:        'Insp. Arnés',
  inspeccion_tieoff:       'Insp. Tie-Off',
  inspeccion_instalaciones:'Insp. Instalaciones',
  inspeccion_hseq:         'Insp. HSEQ',
  reporte_actos:           'Reporte Actos',
  emergencia:              'Emergencia',
}

export const TIPO_COLOR: Record<string, string> = {
  preoperacional:          'bg-brand-100 text-brand-800',
  ats:                     'bg-violet-100 text-violet-800',
  charla:                  'bg-purple-100 text-purple-800',
  permiso_alturas:         'bg-orange-100 text-orange-800',
  permiso_caliente:        'bg-red-100 text-red-800',
  inspeccion_herramientas: 'bg-cyan-100 text-cyan-800',
  inspeccion_epp:          'bg-teal-100 text-teal-800',
  inspeccion_escaleras:    'bg-sky-100 text-sky-800',
  inspeccion_arnes:        'bg-indigo-100 text-indigo-800',
  inspeccion_tieoff:       'bg-brand-100 text-brand-800',
  inspeccion_instalaciones:'bg-emerald-100 text-emerald-800',
  inspeccion_hseq:         'bg-lime-100 text-lime-800',
  reporte_actos:           'bg-amber-100 text-amber-800',
  emergencia:              'bg-rose-100 text-rose-800',
}

export const REVISION_BADGE: Record<string, string> = {
  pendiente: 'bg-yellow-100 text-yellow-800',
  aprobado:  'bg-green-100 text-green-800',
  rechazado: 'bg-red-100 text-red-800',
}

// ── Helpers ──────────────────────────────────────────────────────────────────

export function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('es-CO', {
      day: '2-digit', month: '2-digit', year: 'numeric',
    })
  } catch {
    return iso
  }
}

export function formatRelativeDate(iso: string): string {
  if (!iso) return 'sin actividad'
  const d = new Date(iso)
  const now = Date.now()
  const diff = now - d.getTime()
  const minutes = Math.floor(diff / 60000)
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `hace ${days} día${days !== 1 ? 's' : ''}`
  if (days < 30) return `hace ${Math.floor(days / 7)} sem`
  return formatDate(iso)
}

// ── Cierre de permisos de trabajo ────────────────────────────────────────────
// Los permisos de trabajo tienen dos fases en la app: apertura (se diligencia,
// firma y envía) y cierre (el técnico lo completa DESPUÉS, sobre el MISMO doc
// formularios/{id}). El cierre se guarda dentro de `data` (→ campos_dinamicos):
// fase_permiso, hora_cierre, supervisor_cierre_nombre, condicion_final y
// observaciones_cierre. No hay fecha de cierre — solo la hora cruda que el
// técnico escribió; NO se deriva fecha de ningún otro dato (follow-up de app).

/** Tipos con cierre (los mismos 4 que ofrece la app en _tiposPermiso). */
export const TIPOS_PERMISO_CON_CIERRE: ReadonlySet<string> = new Set([
  'permiso_alturas',
  'permiso_caliente',
  'permiso_electrico',
  'permiso_espacios_confinados',
])

export interface CierrePermiso {
  /** 'cerrado' | 'abierto'. Un permiso sin señal de fase ni datos → no se devuelve cierre. */
  estado: 'cerrado' | 'abierto'
  hora?: string
  supervisor?: string
  condicionFinal?: string
  observaciones?: string
  /** true si la condición final registrada no es "Favorable". */
  noFavorable: boolean
}

function textoNoVacio(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim()
  return t === '' ? undefined : t
}

function unificacionDe(v: unknown): Unificacion | undefined {
  if (!v || typeof v !== 'object') return undefined
  const u = v as Record<string, unknown>
  if (u.estado !== 'ok' && u.estado !== 'revisar') return undefined
  const url = (lado: unknown) => textoNoVacio((lado as Record<string, unknown> | null | undefined)?.url)
  return {
    estado: u.estado,
    motivo: textoNoVacio(u.motivo),
    aperturaUrl: url(u.apertura),
    aperturaVigenteUrl: textoNoVacio(u.apertura_vigente_url),
    cierreUrl: url(u.cierre),
    aperturaDescartada: Array.isArray(u.aperturas_descartadas) && u.aperturas_descartadas.length > 0,
    aviso: textoNoVacio((u.aviso as Record<string, unknown> | null | undefined)?.motivo),
  }
}

/**
 * Estado de cierre de un permiso, o null si el formulario no es un permiso
 * con cierre (o no hay evidencia de su fase).
 * - cerrado: fase_permiso === 'completado' O hay algún dato de cierre con valor.
 * - abierto: fase_permiso === 'apertura' y sin datos de cierre.
 * - null: tipo ajeno, o permiso sin fase ni datos de cierre (anteriores al
 *   flujo de fases: no se afirma "abierto" sin evidencia).
 */
export function cierrePermisoDe(
  f: Pick<Formulario, 'tipo' | 'campos_dinamicos'>,
): CierrePermiso | null {
  if (!TIPOS_PERMISO_CON_CIERRE.has(f.tipo)) return null
  const c = f.campos_dinamicos ?? {}
  const hora = textoNoVacio(c.hora_cierre)
  const supervisor = textoNoVacio(c.supervisor_cierre_nombre)
  const condicionFinal = textoNoVacio(c.condicion_final)
  const observaciones = textoNoVacio(c.observaciones_cierre)
  const hayDatos = !!(hora || supervisor || condicionFinal || observaciones)

  if (c.fase_permiso === 'completado' || hayDatos) {
    return {
      estado: 'cerrado',
      hora, supervisor, condicionFinal, observaciones,
      noFavorable: !!condicionFinal && condicionFinal.toLowerCase() !== 'favorable',
    }
  }
  if (c.fase_permiso === 'apertura') return { estado: 'abierto', noFavorable: false }
  return null
}

// ── Documentos PDF ───────────────────────────────────────────────────────────

export interface DocumentoPdf {
  titulo: string
  url: string
  /** El documento a mostrar primero; los demás son soportes. */
  principal?: boolean
}

type ConPdf = Pick<Formulario, 'pdf_url' | 'pdf_apertura_url' | 'pdf_cierre_url'>
  & Pick<Formulario, 'pdf_unificado_url' | 'unificacion'>

/** Motivos con los que la función deja un permiso sin unificar. */
export const MOTIVOS_UNIFICACION: Record<string, string> = {
  falta_apertura: 'no se encontró el PDF de apertura.',
  sin_apertura_original: 'no consta una apertura anterior al cierre que no esté refirmada.',
  cierre_app_anterior: 'lo cerró una versión anterior de la app, sin PDF de cierre separado.',
  cierre_completo_ambiguo: 'el PDF de cierre trae otras cosas y no se pudo separar la sección de cierre.',
  pdf_url_ajeno: 'hay otro documento que no es ni la apertura ni el cierre.',
  ruta_invalida: 'la ruta de un PDF no corresponde a este permiso.',
  origen_no_encontrado: 'falta en el almacenamiento uno de los PDF de origen.',
  pdf_ilegible: 'uno de los PDF no se pudo leer.',
}

export type EstadoUnificacion = 'vigente' | 'revisar' | 'en_proceso'

/** Hay permiso completo y el documento dejó de traer el PDF de cierre: se conserva. */
export function sinPdfCierreEnRegistro(f: ConPdf): boolean {
  return f.unificacion?.aviso === 'falta_cierre' && !f.pdf_cierre_url
}

/**
 * null = nada que decir (no hay registro de unificación). `en_proceso` = el
 * registro es de una apertura o un cierre que ya cambiaron.
 */
export function estadoUnificacion(f: ConPdf): EstadoUnificacion | null {
  const u = f.unificacion
  if (!u) return null
  const cambioElCierre = u.cierreUrl !== f.pdf_cierre_url && !sinPdfCierreEnRegistro(f)
  if (u.aperturaVigenteUrl !== f.pdf_apertura_url || cambioElCierre) {
    return 'en_proceso'
  }
  if (u.estado === 'revisar') return 'revisar'
  return f.pdf_unificado_url ? 'vigente' : 'en_proceso'
}

/**
 * PDF a mostrar de un formulario. Un permiso unificado trae primero el
 * completo y después sus soportes. Si no, uno nuevo trae dos (apertura y
 * cierre) y uno anterior solo `pdf_url`, que se muestra como siempre.
 * `pdf_url` se muestra siempre que sea otro documento: una app sin actualizar
 * solo escribe ese campo al corregir o cerrar.
 */
export function documentosPdfDe(f: ConPdf): DocumentoPdf[] {
  const { pdf_url, pdf_apertura_url, pdf_cierre_url } = f
  const docs: DocumentoPdf[] = []
  if (estadoUnificacion(f) === 'vigente') {
    const usada = f.unificacion?.aperturaUrl
    const cierre = sinPdfCierreEnRegistro(f) ? f.unificacion?.cierreUrl : pdf_cierre_url
    docs.push({ titulo: 'Permiso completo', url: f.pdf_unificado_url!, principal: true })
    if (usada) docs.push({ titulo: 'Soporte: apertura', url: usada })
    if (pdf_apertura_url && pdf_apertura_url !== usada) {
      docs.push({ titulo: 'Soporte: apertura no incluida', url: pdf_apertura_url })
    }
    if (pdf_url && pdf_url !== usada && pdf_url !== pdf_apertura_url && pdf_url !== cierre) {
      docs.push({ titulo: 'Soporte: otra versión', url: pdf_url })
    }
    if (cierre) docs.push({ titulo: 'Soporte: cierre', url: cierre })
    return docs
  }
  if (pdf_apertura_url) docs.push({ titulo: 'PDF de apertura', url: pdf_apertura_url })
  if (pdf_url && pdf_url !== pdf_apertura_url && pdf_url !== pdf_cierre_url) {
    docs.push({
      titulo: pdf_apertura_url ? 'Documento PDF (otra versión)' : 'Documento PDF',
      url: pdf_url,
    })
  }
  if (pdf_cierre_url) docs.push({ titulo: 'PDF de cierre', url: pdf_cierre_url })
  return docs
}

/**
 * Permiso cerrado sin PDF de cierre propio (no es un error, se avisa):
 * - 'en_documento': la app anterior ya subió el cierre dentro de `pdf_url`.
 * - 'pendiente': no consta que el PDF del cierre haya llegado.
 */
export function avisoPdfCierre(
  f: Pick<Formulario, 'tipo' | 'campos_dinamicos' | 'cierre_subido'> & ConPdf,
): 'pendiente' | 'en_documento' | null {
  if (cierrePermisoDe(f)?.estado !== 'cerrado' || f.pdf_cierre_url) return null
  // El permiso completo ya lo contiene; la nota de unificación lo explica.
  if (estadoUnificacion(f) === 'vigente' && sinPdfCierreEnRegistro(f)) return null
  const otroDocumento = !!f.pdf_url && f.pdf_url !== f.pdf_apertura_url
  return f.cierre_subido && otroDocumento ? 'en_documento' : 'pendiente'
}
