import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { deleteField } from 'firebase/firestore'
import Modal from '../../shared/Modal'
import TextField from '../../shared/TextField'
import SelectField from '../../shared/SelectField'
import { useFirestore } from '../../../hooks/useFirestore'
import type { Cliente, Contacto, CondicionesComerciales } from '../../../types/sigp/cliente'
import { validarDvNit, clientePorNit, nitSoloDigitos } from '../../../types/sigp/cliente'

/** Datos que el formulario entrega al guardar (sin id ni sellos de fecha). */
export interface ClienteFormData {
  nombre: string
  nit: string
  /** Identificación en trámite (ver `Cliente.identificacion_pendiente`): true ⇒ `nit`
   *  va vacío y el doc lleva la marca. Convertir SIEMPRE con
   *  `payloadCliente()` — la resolución elimina el campo, no lo pone en false. */
  identificacion_pendiente: boolean
  estado: 'activo' | 'inactivo'
  usa_preventivos: boolean
  /** C1.1: vocabulario controlado de contratos (alcance de LPUs). */
  contratos: string[]
  contactos: Contacto[]
  condiciones_comerciales: CondicionesComerciales
}

/**
 * Payload de guardado con la semántica de la MARCA TRANSITORIA
 * `identificacion_pendiente` (patrón `pendiente_rut` de proveedores):
 *  - marcada → `identificacion_pendiente: true` (y `nit` va '');
 *  - RESUELTA (el cliente la tenía y ahora se guarda con NIT) →
 *    `deleteField()` — la marca SE ELIMINA, jamás queda en false;
 *  - nunca la tuvo → el campo ni aparece.
 * Lo usan los dos guardados (bandeja y ficha) para no duplicar la regla.
 */
export function payloadCliente(
  data: ClienteFormData,
  previo?: Pick<Cliente, 'identificacion_pendiente'> | null,
): Record<string, unknown> {
  const { identificacion_pendiente, ...resto } = data
  if (identificacion_pendiente) return { ...resto, identificacion_pendiente: true }
  if (previo?.identificacion_pendiente) return { ...resto, identificacion_pendiente: deleteField() }
  return resto
}

interface ClientesFormProps {
  isOpen: boolean
  onClose: () => void
  onSave: (data: ClienteFormData) => Promise<void>
  initial?: Cliente | null
}

const NIT_RE = /^\d{3}\.\d{3}\.\d{3}-\d$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// ── Estado interno (todo string para inputs controlados) ──────────────────────
interface ContactoRow {
  nombre: string
  cargo: string
  email: string
  telefono: string
}

interface FormState {
  nombre: string
  nit: string
  identificacionPendiente: boolean
  estado: 'activo' | 'inactivo'
  usaPreventivos: boolean
  contratos: string[]
  contratoNuevo: string
  contactos: ContactoRow[]
  esquema: 'iva_pleno' | 'aiu'
  aiu: { admin: string; imprevistos: string; utilidad: string }
}

const EMPTY_CONTACTO: ContactoRow = { nombre: '', cargo: '', email: '', telefono: '' }

function toFormState(c: Cliente | null | undefined): FormState {
  if (!c) {
    return {
      nombre: '', nit: '', identificacionPendiente: false, estado: 'activo', usaPreventivos: false,
      contratos: [], contratoNuevo: '',
      contactos: [{ ...EMPTY_CONTACTO }],
      esquema: 'iva_pleno',
      aiu: { admin: '', imprevistos: '', utilidad: '' },
    }
  }
  const aiu = c.condiciones_comerciales.aiu_defaults
  return {
    nombre: c.nombre,
    nit: c.nit,
    identificacionPendiente: c.identificacion_pendiente === true,
    estado: c.estado,
    usaPreventivos: c.usa_preventivos ?? false,
    contratos: c.contratos ?? [],
    contratoNuevo: '',
    contactos: c.contactos.length
      ? c.contactos.map(ct => ({
          nombre: ct.nombre,
          cargo: ct.cargo ?? '',
          email: ct.email ?? '',
          telefono: ct.telefono ?? '',
        }))
      : [{ ...EMPTY_CONTACTO }],
    esquema: c.condiciones_comerciales.esquema_impuestos,
    aiu: {
      admin: aiu ? String(aiu.admin) : '',
      imprevistos: aiu ? String(aiu.imprevistos) : '',
      utilidad: aiu ? String(aiu.utilidad) : '',
    },
  }
}

function toFormData(s: FormState): ClienteFormData {
  const contactos: Contacto[] = s.contactos
    .filter(c => c.nombre.trim())
    .map(c => ({
      nombre: c.nombre.trim(),
      ...(c.cargo.trim() ? { cargo: c.cargo.trim() } : {}),
      ...(c.email.trim() ? { email: c.email.trim() } : {}),
      ...(c.telefono.trim() ? { telefono: c.telefono.trim() } : {}),
    }))

  const condiciones_comerciales: CondicionesComerciales =
    s.esquema === 'aiu'
      ? {
          esquema_impuestos: 'aiu',
          aiu_defaults: {
            admin: Number(s.aiu.admin),
            imprevistos: Number(s.aiu.imprevistos),
            utilidad: Number(s.aiu.utilidad),
          },
        }
      : { esquema_impuestos: 'iva_pleno' }

  return {
    nombre: s.nombre.trim(),
    // En trámite ⇒ nit VACÍO y marcado — jamás un número de relleno.
    nit: s.identificacionPendiente ? '' : s.nit.trim(),
    identificacion_pendiente: s.identificacionPendiente,
    estado: s.estado,
    usa_preventivos: s.usaPreventivos,
    contratos: s.contratos,
    contactos,
    condiciones_comerciales,
  }
}

type Errors = {
  nombre?: string
  nit?: string
  contactos?: (string | undefined)[]
  aiu?: { admin?: string; imprevistos?: string; utilidad?: string }
}

function isPct(v: string): boolean {
  const n = Number(v)
  return v.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 100
}

export default function ClientesForm({ isOpen, onClose, onSave, initial }: ClientesFormProps) {
  const [form, setForm] = useState<FormState>(toFormState(null))
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)
  // 04-nov (caso Edificio Universal ×2): clientes existentes para avisar el
  // NIT duplicado MIENTRAS se escribe, no solo al guardar. Best-effort: si la
  // carga falla no se bloquea el formulario (el chequeo queda sin datos).
  const [existentes, setExistentes] = useState<Cliente[]>([])
  const { getAll } = useFirestore()

  useEffect(() => {
    setForm(toFormState(initial))
    setErrors({})
  }, [initial, isOpen])

  useEffect(() => {
    if (!isOpen) return
    let vivo = true
    getAll('clientes')
      .then(d => { if (vivo) setExistentes(d as Cliente[]) })
      .catch(() => { /* sin datos no hay chequeo — el resto del form sigue */ })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  // En EDICIÓN con el NIT intacto no se chequea (IHS/Vertis comparten NIT
  // legítimamente — misma entidad); solo si el NIT se está cambiando.
  const duplicado = useMemo(() => {
    if (form.identificacionPendiente) return null   // sin NIT no hay con qué comparar
    const nitOriginal = initial ? nitSoloDigitos(initial.nit) : null
    if (nitOriginal && nitSoloDigitos(form.nit) === nitOriginal) return null
    return clientePorNit(form.nit, existentes, initial?.id)
  }, [form.nit, form.identificacionPendiente, existentes, initial])

  const set = <K extends keyof FormState>(key: K, val: FormState[K]) => {
    setForm(f => ({ ...f, [key]: val }))
  }

  const setContacto = (i: number, key: keyof ContactoRow, val: string) => {
    setForm(f => ({
      ...f,
      contactos: f.contactos.map((c, j) => (j === i ? { ...c, [key]: val } : c)),
    }))
  }

  const addContacto = () =>
    setForm(f => ({ ...f, contactos: [...f.contactos, { ...EMPTY_CONTACTO }] }))

  const removeContacto = (i: number) =>
    setForm(f => ({
      ...f,
      contactos: f.contactos.length > 1 ? f.contactos.filter((_, j) => j !== i) : f.contactos,
    }))

  const setAiu = (key: keyof FormState['aiu'], val: string) =>
    setForm(f => ({ ...f, aiu: { ...f.aiu, [key]: val } }))

  const validate = (): boolean => {
    const e: Errors = {}
    if (!form.nombre.trim() || form.nombre.trim().length < 3)
      e.nombre = 'Mínimo 3 caracteres'
    // Identificación EN TRÁMITE: el cliente existe sin NIT (marcado) — se
    // omiten TODAS las validaciones del NIT; vuelven al desmarcar.
    if (form.identificacionPendiente) { /* sin chequeos de NIT */ }
    else if (!form.nit.trim()) e.nit = 'El NIT es requerido'
    else if (!NIT_RE.test(form.nit.trim())) e.nit = 'Formato: 123.456.789-6'
    else {
      // 04-nov (caso IHS/Vertis): el dígito de verificación DIAN se valida
      // al guardar — un DV errado no entra. (Un relleno DV-válido sí pasa:
      // el DV atrapa typos, no inventos.)
      const dv = validarDvNit(form.nit.trim())
      if (!dv.ok) e.nit = `El dígito de verificación no corresponde${dv.dv !== null ? ` — para esa base el DV es ${dv.dv}` : ''}`
      // NIT único: si ya existe, NO se crea otro (el aviso bajo el campo
      // dice cuál es y ofrece abrirlo).
      else if (duplicado) e.nit = `Ya existe un cliente con este NIT: ${duplicado.nombre}`
    }

    const contactErrs = form.contactos.map(c => {
      const algo = c.nombre.trim() || c.cargo.trim() || c.email.trim() || c.telefono.trim()
      if (algo && !c.nombre.trim()) return 'El nombre del contacto es requerido'
      if (c.email.trim() && !EMAIL_RE.test(c.email.trim())) return 'Correo inválido'
      return undefined
    })
    if (contactErrs.some(Boolean)) e.contactos = contactErrs

    if (form.esquema === 'aiu') {
      const aiuErr: NonNullable<Errors['aiu']> = {}
      if (!isPct(form.aiu.admin)) aiuErr.admin = '0–100'
      if (!isPct(form.aiu.imprevistos)) aiuErr.imprevistos = '0–100'
      if (!isPct(form.aiu.utilidad)) aiuErr.utilidad = '0–100'
      if (Object.keys(aiuErr).length) e.aiu = aiuErr
    }

    setErrors(e)
    return !e.nombre && !e.nit && !e.contactos && !e.aiu
  }

  const handleSave = async () => {
    if (!validate()) return
    setSaving(true)
    try {
      await onSave(toFormData(form))
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      title={initial ? 'Editar cliente' : 'Nuevo cliente'}
      onClose={onClose}
      size="lg"
      actions={[
        { label: 'Cancelar', onClick: onClose, variant: 'secondary' },
        { label: 'Guardar', onClick: handleSave, variant: 'primary', loading: saving },
      ]}
    >
      <div className="space-y-5">
        <TextField
          label="Nombre o razón social"
          value={form.nombre}
          onChange={v => set('nombre', v)}
          error={errors.nombre}
          placeholder="Ej: Ingemec S.A.S"
          required
        />

        <TextField
          label="NIT"
          value={form.identificacionPendiente ? '' : form.nit}
          onChange={v => set('nit', v)}
          error={errors.nit}
          placeholder={form.identificacionPendiente ? 'En trámite ante la DIAN' : '900.123.456-8'}
          hint={form.identificacionPendiente ? undefined : 'Formato: 900.123.456-8'}
          required={!form.identificacionPendiente}
          disabled={form.identificacionPendiente}
        />

        {/* Identificación en trámite — patrón pendiente_rut de proveedores:
            el cliente existe SIN NIT, marcado; la marca se quita sola al
            registrar el NIT real desde este mismo formulario. */}
        <label className="flex items-start gap-2 text-sm text-gray-700 -mt-2">
          <input
            type="checkbox"
            checked={form.identificacionPendiente}
            onChange={e => set('identificacionPendiente', e.target.checked)}
            className="w-4 h-4 mt-0.5 accent-brand-700"
          />
          <span>
            Identificación en trámite
            <span className="block text-xs text-gray-500">
              La entidad aún no tiene NIT asignado (p. ej. una copropiedad recién
              constituida). Se registra sin NIT y queda marcada como pendiente —
              visible en la bandeja y en la ficha.
            </span>
          </span>
        </label>

        {form.identificacionPendiente && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 -mt-2">
            {initial?.identificacion_pendiente
              ? 'Cuando la DIAN asigne el NIT: desmarcá la casilla, registralo acá y guardá — la marca se quita sola.'
              : 'Se puede cotizar con la identificación en trámite. Cuando la DIAN asigne el NIT, editá el cliente y registralo — la marca se quita sola.'}
          </div>
        )}

        {duplicado && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 space-y-1 -mt-2">
            <p>
              ⚠ Este NIT ya está registrado: <strong>{duplicado.nombre}</strong>
              {duplicado.estado === 'inactivo' && <span className="font-medium"> (inactivo)</span>}.
            </p>
            <p className="text-xs text-amber-800">
              {duplicado.estado === 'inactivo'
                ? 'El cliente ya existe pero está dado de baja — reactivalo en vez de crear un duplicado.'
                : 'No se va a crear un duplicado — abrí el existente y trabajá sobre él.'}
            </p>
            <Link
              to={`/sigp/clientes/${duplicado.id}`}
              onClick={onClose}
              className="inline-block text-xs font-semibold text-amber-900 underline hover:text-amber-950"
            >
              Abrir {duplicado.nombre} →
            </Link>
          </div>
        )}

        {/* ── Contactos ─────────────────────────────────────────────────── */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium text-gray-700">Contactos</label>
            <button
              type="button"
              onClick={addContacto}
              className="text-xs font-medium text-brand-700 hover:text-brand-800"
            >
              + Agregar contacto
            </button>
          </div>
          <div className="space-y-3">
            {form.contactos.map((c, i) => (
              <div key={i} className="rounded-lg border border-gray-200 p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1">
                    <input
                      value={c.nombre}
                      onChange={e => setContacto(i, 'nombre', e.target.value)}
                      placeholder="Nombre"
                      className={`px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300 ${
                        errors.contactos?.[i] ? 'border-red-400' : 'border-gray-300'
                      }`}
                    />
                    <input
                      value={c.cargo}
                      onChange={e => setContacto(i, 'cargo', e.target.value)}
                      placeholder="Cargo"
                      className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300"
                    />
                    <input
                      value={c.email}
                      onChange={e => setContacto(i, 'email', e.target.value)}
                      placeholder="Correo"
                      className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300"
                    />
                    <input
                      value={c.telefono}
                      onChange={e => setContacto(i, 'telefono', e.target.value)}
                      placeholder="Teléfono"
                      className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300"
                    />
                  </div>
                  {form.contactos.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeContacto(i)}
                      className="p-2 text-gray-400 hover:text-red-600 transition"
                      aria-label="Quitar contacto"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  )}
                </div>
                {errors.contactos?.[i] && (
                  <p className="text-xs text-red-600">{errors.contactos[i]}</p>
                )}
              </div>
            ))}
          </div>
          <p className="text-xs text-gray-400">
            Opcional. Las filas vacías se descartan al guardar.
          </p>
        </div>

        {/* ── Contratos (C1.1 — alcance de listas de precios) ─────────────── */}
        <div className="space-y-2 rounded-lg bg-gray-50 border border-gray-200 p-4">
          <p className="text-sm font-semibold text-gray-700">Contratos</p>
          <p className="text-xs text-gray-500">
            Vocabulario del cliente para separar listas de precios por contrato
            (y naturaleza OPEX/CAPEX). Vacío = el cliente maneja una sola lista.
          </p>
          {form.contratos.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {form.contratos.map(c => (
                <span key={c} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-50 border border-brand-200 text-xs text-brand-800">
                  {c}
                  <button type="button" aria-label={`Quitar ${c}`}
                    onClick={() => set('contratos', form.contratos.filter(x => x !== c))}
                    className="text-brand-400 hover:text-red-600">×</button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input value={form.contratoNuevo}
              onChange={e => set('contratoNuevo', e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  const v = form.contratoNuevo.trim()
                  if (v && !form.contratos.includes(v)) {
                    setForm(f => ({ ...f, contratos: [...f.contratos, v], contratoNuevo: '' }))
                  }
                }
              }}
              placeholder="Ej: Contrato marco obra civil 2026"
              className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300" />
            <button type="button"
              onClick={() => {
                const v = form.contratoNuevo.trim()
                if (v && !form.contratos.includes(v)) {
                  setForm(f => ({ ...f, contratos: [...f.contratos, v], contratoNuevo: '' }))
                }
              }}
              className="px-3 py-2 rounded-lg text-sm font-medium border border-gray-300 text-gray-700 hover:bg-gray-100 transition">
              ＋ Agregar
            </button>
          </div>
        </div>

        {/* ── Condiciones comerciales ───────────────────────────────────── */}
        <div className="space-y-3 rounded-lg bg-gray-50 border border-gray-200 p-4">
          <p className="text-sm font-semibold text-gray-700">Condiciones comerciales</p>
          <SelectField
            label="Esquema de impuestos"
            value={form.esquema}
            onChange={v => set('esquema', v as 'iva_pleno' | 'aiu')}
            options={[
              { value: 'iva_pleno', label: 'IVA pleno' },
              { value: 'aiu', label: 'AIU (Administración, Imprevistos, Utilidad)' },
            ]}
            required
          />
          {form.esquema === 'aiu' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Porcentajes AIU por defecto <span className="text-gray-400 font-normal">(enteros, %)</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['admin', 'imprevistos', 'utilidad'] as const).map(k => (
                  <div key={k}>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.aiu[k]}
                      onChange={e => setAiu(k, e.target.value)}
                      placeholder={k === 'admin' ? 'Admin' : k === 'imprevistos' ? 'Imprev.' : 'Utilidad'}
                      className={`w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-300 ${
                        errors.aiu?.[k] ? 'border-red-400' : 'border-gray-300'
                      }`}
                    />
                    <p className="mt-0.5 text-[11px] text-gray-500 capitalize">
                      {k === 'admin' ? 'Administración' : k}
                      {errors.aiu?.[k] && <span className="text-red-600 ml-1">{errors.aiu[k]}</span>}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Ruta B — el cliente de PREVENTIVOS (precio de matriz). Semántica
              singular: un solo cliente flaggeado activo a la vez. */}
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={form.usaPreventivos}
              onChange={e => set('usaPreventivos', e.target.checked)}
              className="w-4 h-4 accent-brand-700" />
            Cliente de preventivos (precio de matriz — metodología torres)
          </label>
        </div>

        <SelectField
          label="Estado"
          value={form.estado}
          onChange={v => set('estado', v as 'activo' | 'inactivo')}
          options={[
            { value: 'activo', label: 'Activo' },
            { value: 'inactivo', label: 'Inactivo' },
          ]}
          required
        />
      </div>
    </Modal>
  )
}
