import { useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { toast } from './shared/Toast'
import { Formulario, TIPO_LABELS } from './RegistrosTable'
import { puedeAprobarRegistros } from '../types/sigp/permisos'
import type { Obra } from './ObrasTable'
import { getEstadoGeo } from '../utils/geo'
import { SeccionCierrePermiso } from './CierrePermiso'
import {
  documentosPdfDe, avisoPdfCierre, estadoUnificacion, sinPdfCierreEnRegistro, MOTIVOS_UNIFICACION,
} from '../types/formulario'

interface Props {
  formulario: Formulario
  obra?: Obra
  onClose: () => void
  onVistobueno: (
    id: string,
    estado: 'aprobado' | 'rechazado',
    observacion: string,
    revisadoPor: string,
  ) => Promise<void>
  onPdfDescargado?: (id: string) => void
}

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleString('es-CO', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    })
  } catch { return iso }
}

// ── Componente ───────────────────────────────────────────────────────────────

export default function RegistroDetalleModal({ formulario: f, obra, onClose, onVistobueno, onPdfDescargado }: Props) {
  const { user } = useAuth()
  const geo = getEstadoGeo(f.ubicacion, obra?.coordenadas_sitio)
  const [revEstado, setRevEstado] = useState<'aprobado' | 'rechazado'>(
    f.revision_sst?.estado === 'rechazado' ? 'rechazado' : 'aprobado'
  )
  const [observacion, setObservacion] = useState(f.revision_sst?.observacion ?? '')
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    setSaving(true)
    try {
      await onVistobueno(f.id, revEstado, observacion, user?.nombre ?? 'SST')
      toast(`Formulario ${revEstado} correctamente`)
    } catch {
      toast('Error al guardar revisión', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 overflow-y-auto"
      aria-modal="true"
      role="dialog"
    >
      {/* Overlay */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />

      {/* Panel */}
      <div className="relative bg-white rounded-xl shadow-2xl w-full max-w-3xl my-8 flex flex-col">

        {/* Header */}
        <div className="flex items-start justify-between px-6 py-4 border-b border-gray-100 flex-shrink-0">
          <div>
            <h2 className="text-base font-semibold text-gray-800">
              {TIPO_LABELS[f.tipo] ?? f.tipo}
            </h2>
            <p className="text-xs text-gray-400 mt-0.5 font-mono">
              {f.codigo_formato} · ID: {f.id.slice(0, 12)}…
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition"
            aria-label="Cerrar"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-6 overflow-y-auto" style={{ maxHeight: '75vh' }}>

          {/* Indicador geo: solo se muestra si el formulario se diligenció lejos del sitio.
              Informativo — no interfiere con el flujo de revisión. */}
          {geo.estado === 'fuera_de_sitio' && geo.distanciaMetros !== undefined && (
            <div className="flex items-start gap-2 bg-orange-50 border border-orange-200 rounded-lg p-3">
              <svg className="w-4 h-4 text-orange-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <p className="text-sm text-orange-800">
                Diligenciado fuera del sitio: {Math.round(geo.distanciaMetros)} m del punto de la obra.
              </p>
            </div>
          )}

          {/* Información general */}
          <section>
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">
              Información general
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-3">
              <InfoItem label="Técnico"     value={f.responsable} />
              <InfoItem label="Obra"        value={f.proyecto} />
              <InfoItem label="Fecha envío" value={formatDate(f.timestamp_creacion)} />
              {f.ciudad    && <InfoItem label="Ciudad"    value={f.ciudad} />}
              {f.direccion && <InfoItem label="Dirección" value={f.direccion} />}
              {f.version   && <InfoItem label="Versión"   value={f.version} />}
            </div>
          </section>

          {/* Cierre del permiso (solo permisos de trabajo) */}
          <SeccionCierrePermiso f={f} />

          {/* Fotos */}
          {f.fotos_urls && f.fotos_urls.length > 0 && (
            <section>
              <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">
                Evidencias fotográficas ({f.fotos_urls.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {f.fotos_urls.map((url, i) => (
                  <a
                    key={i}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block"
                  >
                    <img
                      src={url}
                      alt={`Foto ${i + 1}`}
                      className="w-20 h-20 object-cover rounded-lg border border-gray-200 hover:opacity-80 transition"
                    />
                  </a>
                ))}
              </div>
            </section>
          )}

          {/* PDF: apertura y cierre del permiso, o el único documento */}
          {avisoPdfCierre(f) === 'pendiente' && (
            <div
              role="status"
              className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-800"
            >
              <strong>Cierre pendiente de subir.</strong> El permiso figura cerrado, pero no hay un
              PDF de cierre.
              {documentosPdfDe(f).some(d => d.titulo.startsWith('Documento PDF')) &&
                ' En permisos anteriores, el cierre puede venir dentro del «Documento PDF».'}
            </div>
          )}
          {avisoPdfCierre(f) === 'en_documento' && (
            <p role="status" className="bg-gray-50 border border-gray-200 rounded-lg p-3 text-sm text-gray-600">
              Sin PDF de cierre separado: el cierre se subió dentro del «Documento PDF» (app sin
              actualizar).
            </p>
          )}
          <AvisoUnificacion f={f} />
          <DocumentosPdf f={f} onAbrir={() => onPdfDescargado?.(f.id)} />

          {/* ── Revisión SST / Visto bueno ──────────────────────────────────── */}
          <section className="border border-gray-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-brand-700 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <h3 className="text-sm font-semibold text-gray-700">Revisión SST</h3>
              {f.revision_sst?.estado && (
                <span
                  className={`ml-auto text-xs px-2.5 py-0.5 rounded-full font-medium capitalize ${
                    f.revision_sst.estado === 'aprobado'  ? 'bg-green-100 text-green-800' :
                    f.revision_sst.estado === 'rechazado' ? 'bg-red-100 text-red-800' :
                    'bg-yellow-100 text-yellow-800'
                  }`}
                >
                  {f.revision_sst.estado}
                </span>
              )}
            </div>

            {f.revision_sst?.revisado_por && (
              <p className="text-xs text-gray-400">
                Revisado por{' '}
                <strong className="text-gray-600">{f.revision_sst.revisado_por}</strong>
                {f.revision_sst.fecha_revision &&
                  ` · ${new Date(f.revision_sst.fecha_revision).toLocaleDateString('es-CO')}`}
              </p>
            )}

            {/* Controles de revisión: solo roles con permiso de aprobar/rechazar
                (admin, sst, gestion_integral, residente_sst). Los demás (p. ej.
                gerencia_general) ven el estado de revisión, pero no lo editan. */}
            {puedeAprobarRegistros(user?.rol) && (
              <>
            {/* Toggle aprobar / rechazar */}
            <div className="flex gap-3">
              <label
                className={`relative flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg border-2 cursor-pointer text-sm font-medium transition select-none ${
                  revEstado === 'aprobado'
                    ? 'border-green-500 bg-green-50 text-green-700'
                    : 'border-gray-200 text-gray-500 hover:border-gray-300'
                }`}
              >
                <input
                  type="radio"
                  name="rev"
                  value="aprobado"
                  className="sr-only"
                  checked={revEstado === 'aprobado'}
                  onChange={() => setRevEstado('aprobado')}
                />
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                Aprobar
              </label>

              <label
                className={`relative flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg border-2 cursor-pointer text-sm font-medium transition select-none ${
                  revEstado === 'rechazado'
                    ? 'border-red-500 bg-red-50 text-red-700'
                    : 'border-gray-200 text-gray-500 hover:border-gray-300'
                }`}
              >
                <input
                  type="radio"
                  name="rev"
                  value="rechazado"
                  className="sr-only"
                  checked={revEstado === 'rechazado'}
                  onChange={() => setRevEstado('rechazado')}
                />
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
                Rechazar
              </label>
            </div>

            <textarea
              value={observacion}
              onChange={e => setObservacion(e.target.value)}
              placeholder="Observación (opcional)..."
              rows={2}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
            />

            <button
              onClick={handleSave}
              disabled={saving}
              className="w-full py-2.5 rounded-lg bg-brand-700 hover:bg-brand-800 text-white text-sm font-medium transition disabled:opacity-50"
            >
              {saving ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Guardando…
                </span>
              ) : (
                'Guardar revisión'
              )}
            </button>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

// ── Subcomponentes ────────────────────────────────────────────────────────────

function PdfViewer({ titulo, url, onAbrir }: { titulo: string; url: string; onAbrir?: () => void }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <section>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
          {titulo}
        </h3>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setExpanded(e => !e)}
            className="text-xs text-brand-700 hover:text-brand-800 font-medium hover:underline"
          >
            {expanded ? 'Ocultar vista previa' : 'Ver en panel'}
          </button>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onAbrir?.()}
            className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 hover:underline"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
            </svg>
            Abrir
          </a>
        </div>
      </div>
      {expanded && (
        <iframe
          src={url}
          className="w-full rounded-lg border border-gray-200"
          style={{ height: '520px' }}
          title={`Vista previa: ${titulo}`}
        />
      )}
    </section>
  )
}

/** Por qué no hay (o no está al día) el permiso en un solo PDF. */
function AvisoUnificacion({ f }: { f: Formulario }) {
  const estado = estadoUnificacion(f)
  const motivo = f.unificacion?.motivo
  const caja = 'rounded-lg p-3 text-sm border'

  if (estado === 'en_proceso') {
    return (
      <p role="status" className={`${caja} bg-gray-50 border-gray-200 text-gray-600`}>
        Unificación en proceso. Mientras tanto se muestran los PDF originales.
      </p>
    )
  }
  // El cierre de la app anterior ya lo explica el aviso de cierre.
  if (estado === 'revisar' && !(motivo === 'cierre_app_anterior' && avisoPdfCierre(f))) {
    return (
      <p role="status" className={`${caja} bg-amber-50 border-amber-200 text-amber-800`}>
        <strong>Permiso sin unificar:</strong>{' '}
        {MOTIVOS_UNIFICACION[motivo ?? ''] ?? 'requiere revisión.'} Se muestran los PDF originales.
      </p>
    )
  }
  if (estado !== 'vigente') return null
  const descartada = !!f.unificacion?.aperturaDescartada
  const sinCierre = sinPdfCierreEnRegistro(f)
  if (!descartada && !sinCierre) return null
  return (
    <p role="status" className={`${caja} bg-amber-50 border-amber-200 text-amber-800`}>
      {descartada && (
        <>
          <strong>El permiso completo usa la apertura original.</strong> Hay otro documento que no
          se incluyó: está refirmado o no consta que sea anterior al cierre.{' '}
        </>
      )}
      {sinCierre && 'El registro ya no trae el PDF de cierre; el permiso completo conserva el que se unió.'}
    </p>
  )
}

/** El principal con visor; los soportes del permiso completo, como enlaces. */
function DocumentosPdf({ f, onAbrir }: { f: Formulario; onAbrir: () => void }) {
  const docs = documentosPdfDe(f)
  const hayPrincipal = docs.some(d => d.principal)
  const soportes = hayPrincipal ? docs.filter(d => !d.principal) : []

  return (
    <>
      {docs.filter(d => !soportes.includes(d)).map(d => (
        <PdfViewer key={`${f.id}-${d.titulo}`} titulo={d.titulo} url={d.url} onAbrir={onAbrir} />
      ))}
      {soportes.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {soportes.map(d => (
            <li key={d.titulo}>
              <a
                href={d.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onAbrir}
                className="text-xs text-brand-700 hover:text-brand-800 hover:underline"
              >
                {d.titulo}
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-medium text-gray-400 uppercase tracking-wide">{label}</p>
      <p className="text-sm text-gray-700 mt-0.5 break-words">{value}</p>
    </div>
  )
}
