// Módulo Compras (C1) — Proveedores.
//
// MODELO NEG: los materiales los compra NEG (no el contratista) — el
// proveedor es la contraparte de esas compras (C2: órdenes de compra, aún
// por construir). Doc id = identificación NORMALIZADA (regla de negocio: sin
// duplicados por el mismo NIT/CC/CE, ver `normalizarIdentificacion`).
//
// Identidad + rut_url son visibles a los operativos con acceso SIGP (C2 los
// necesita para elegir proveedor); lo BANCARIO vive en la subcolección
// privada `proveedores/{id}/privado/datos_bancarios`, solo para
// gerencia_administrativa/admin — mismo principio de separación que la
// proyección `verificaciones_sst` del Bloque 3a administrativo.
import type { Timestamp } from 'firebase/firestore'

/** Un contacto (asesor) del proveedor. Desde dic-2026 un proveedor puede
 *  tener VARIOS — caso Toxement: un asesor por ciudad (Medellín / Bogotá). */
export interface ContactoProveedor {
  nombre: string        // obligatorio al capturar contactos nuevos
  telefono: string
  correo: string
  /** Ciudad o zona que atiende — el discriminador entre asesores. */
  ciudad?: string
  cargo?: string
}

/**
 * Traza de la carga masiva de proveedores (nov-2026, maestra contable).
 * Solo existe en docs nacidos de esa carga — el formulario del panel jamás
 * lo crea.
 *
 * SEMÁNTICA (decisión del coordinador, 25-nov-2026): `origen` e `id_fuente`
 * son PERMANENTES (de dónde salió el registro). Las MARCAS (`pendiente_rut`,
 * `rut_sin_verificar`, `por_validar`) son PENDIENTES DE RESOLVER: al
 * resolverse SE ELIMINAN del doc (deleteField), nunca se dejan en false —
 * un false no distingue "resuelto" de "nunca se revisó". Presencia =
 * pendiente; ausencia = resuelto o no aplica.
 */
export interface CargaMasivaProveedor {
  origen: string            // p. ej. 'maestra_proveedores_2026-11'
  id_fuente: string         // fila de la maestra (PROV-NNNN)
  /** Cargado sin RUT (`rut_url: ''`). Se quita al subir el RUT (Editar). */
  pendiente_rut?: true
  /** RUT adjuntado por coincidencia de NOMBRE (PDF escaneado — el NIT no se
   *  pudo leer del contenido). Se quita al confirmar o reemplazar el RUT. */
  rut_sin_verificar?: true
  /** Duplicado sin resolver en la fuente: motivo legible para Marcela. */
  por_validar?: string
  /** El otro lado del par duplicado que NO se cargó — con esto se puede
   *  reconstruir si se decide que el bueno era el otro. */
  duplicado_descartado?: { id_fuente: string; nit: string }
}

/** Documento principal de la colección `proveedores` (doc id = identificación normalizada). */
export interface Proveedor {
  id: string
  identificacion: string
  tipo_identificacion: 'nit' | 'cc' | 'ce'
  tipo_persona: 'natural' | 'juridica'
  razon_social: string
  /** URL con token del RUT en Storage. `''` = sin RUT (solo docs de la carga
   *  masiva, siempre acompañado de `carga_masiva.pendiente_rut`). */
  rut_url: string
  /**
   * ⚠ ESPEJO DERIVADO de `contactos[0]` (el predeterminado). NADIE lo edita
   * directamente: se REESCRIBE en cada guardado de contactos vía
   * `payloadContactos()`. Se conserva para no romper lectores viejos — un
   * espejo editado a mano deja de ser espejo y se vuelve una segunda verdad.
   * Leer los contactos SIEMPRE con `contactosDe()`.
   */
  contacto: ContactoProveedor
  /** Lista de contactos; `[0]` = predeterminado (convención, sin flag).
   *  MIGRACIÓN PEREZOSA: AUSENTE en los docs previos (dic-2026) — se lee
   *  `contacto` como único elemento vía `contactosDe()`; el doc materializa
   *  la lista la primera vez que se editan sus contactos. Cero escrituras
   *  de migración. */
  contactos?: ContactoProveedor[]
  /** ¿El proveedor es RESPONSABLE DE IVA? (dic-2026). true = Sí, false = No,
   *  AUSENTE = desconocido / sin confirmar (jamás se escribe un valor por
   *  defecto ni se migra). Lo consume el desglose de factura de la
   *  preliquidación vía lookup por identificación (`politicaModalidadPorIva`). */
  responsable_iva?: boolean
  estado: 'activo' | 'inactivo'
  creado_por: string
  fecha_creacion: Timestamp
  fecha_actualizacion?: Timestamp
  carga_masiva?: CargaMasivaProveedor
}

/** Subcolección privada `proveedores/{id}/privado/datos_bancarios`. */
export interface DatosBancariosProveedor {
  banco: string
  tipo_cuenta: 'ahorros' | 'corriente'
  numero_cuenta: string
  certificacion_bancaria_url: string
  actualizado_por: string
  fecha_actualizacion: Timestamp
}

/** Semilla de autocompletado de contactos (colección `contactos_lookup`, solo lectura). */
export interface ContactoLookup {
  id: string
  nombre: string
  correo: string
}

// ── Constantes con labels ──────────────────────────────────────────────────

export const TIPOS_IDENTIFICACION = ['nit', 'cc', 'ce'] as const
export type TipoIdentificacion = (typeof TIPOS_IDENTIFICACION)[number]
export const TIPO_IDENTIFICACION_LABEL: Record<TipoIdentificacion, string> = {
  nit: 'NIT',
  cc: 'Cédula de ciudadanía',
  ce: 'Cédula de extranjería',
}

export const TIPOS_PERSONA = ['natural', 'juridica'] as const
export type TipoPersona = (typeof TIPOS_PERSONA)[number]
export const TIPO_PERSONA_LABEL: Record<TipoPersona, string> = {
  natural: 'Persona natural',
  juridica: 'Persona jurídica',
}

export const TIPOS_CUENTA = ['ahorros', 'corriente'] as const
export type TipoCuenta = (typeof TIPOS_CUENTA)[number]
export const TIPO_CUENTA_LABEL: Record<TipoCuenta, string> = {
  ahorros: 'Ahorros',
  corriente: 'Corriente',
}

export const ESTADO_PROVEEDOR_LABEL: Record<Proveedor['estado'], string> = {
  activo: 'Activo',
  inactivo: 'Inactivo',
}
export const ESTADO_PROVEEDOR_COLOR: Record<Proveedor['estado'], string> = {
  activo: 'bg-emerald-100 text-emerald-800',
  inactivo: 'bg-gray-100 text-gray-700',
}

// ── Helpers puros ───────────────────────────────────────────────────────────

/**
 * Normaliza una identificación para usarla como doc id / clave de
 * comparación: quita todo lo que no sea alfanumérico y pasa a mayúsculas.
 * '900.555.111-2' → '9005551112'. Sin alfanuméricos → ''.
 */
export function normalizarIdentificacion(s: string): string {
  return s.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
}

// ── Contactos múltiples (dic-2026) ─────────────────────────────────────────

const txt = (s: unknown): string => (typeof s === 'string' ? s.trim() : '')

/** Contacto sin ningún dato (nombre, teléfono, correo, ciudad, cargo vacíos). */
export function contactoVacio(c: Partial<ContactoProveedor> | null | undefined): boolean {
  if (!c || typeof c !== 'object') return true
  return !txt(c.nombre) && !txt(c.telefono) && !txt(c.correo) && !txt(c.ciudad) && !txt(c.cargo)
}

/** Copia limpia: textos recortados; `ciudad`/`cargo` solo si traen dato. */
export function normalizarContacto(c: Partial<ContactoProveedor>): ContactoProveedor {
  const out: ContactoProveedor = { nombre: txt(c.nombre), telefono: txt(c.telefono), correo: txt(c.correo) }
  if (txt(c.ciudad)) out.ciudad = txt(c.ciudad)
  if (txt(c.cargo)) out.cargo = txt(c.cargo)
  return out
}

/**
 * FUENTE ÚNICA de lectura de contactos (migración perezosa):
 * `contactos` si existe; si no, el `contacto` singular como único elemento.
 * Filtra ausentes y vacíos — jamás devuelve `[undefined]` ni un contacto sin
 * ningún dato (censo 02-dic-2026: 22 de 178 proveedores tienen el contacto
 * singular totalmente vacío). `[0]` = predeterminado.
 */
export function contactosDe(p: { contacto?: Partial<ContactoProveedor> | null; contactos?: Partial<ContactoProveedor>[] | null }): ContactoProveedor[] {
  const base = Array.isArray(p.contactos) ? p.contactos : (p.contacto ? [p.contacto] : [])
  return base.filter(c => !contactoVacio(c)).map(c => normalizarContacto(c))
}

/** El espejo `contacto` que corresponde a una lista (vacía → contacto vacío). */
export function espejoContacto(lista: ContactoProveedor[]): ContactoProveedor {
  return lista.length ? normalizarContacto(lista[0]) : { nombre: '', telefono: '', correo: '' }
}

/** Payload de guardado: la lista materializada (sin vacíos) + su espejo. */
export function payloadContactos(lista: Partial<ContactoProveedor>[]): { contactos: ContactoProveedor[]; contacto: ContactoProveedor } {
  const contactos = lista.filter(c => !contactoVacio(c)).map(c => normalizarContacto(c))
  return { contactos, contacto: espejoContacto(contactos) }
}

/** Mueve el contacto `i` al índice 0 (★ Hacer predeterminado). */
export function hacerPredeterminado<T>(lista: T[], i: number): T[] {
  if (i <= 0 || i >= lista.length) return [...lista]
  return [lista[i], ...lista.slice(0, i), ...lista.slice(i + 1)]
}

/** ¿Dos listas de contactos son iguales (tras normalizar)? */
export function mismosContactos(a: Partial<ContactoProveedor>[], b: Partial<ContactoProveedor>[]): boolean {
  const na = payloadContactos(a).contactos, nb = payloadContactos(b).contactos
  return JSON.stringify(na) === JSON.stringify(nb)
}

/** Rótulo para el selector: «Diego Garzón — Bogotá» (con lo que haya). */
export function etiquetaContacto(c: Partial<ContactoProveedor>): string {
  const nombre = txt(c.nombre) || txt(c.correo) || txt(c.telefono) || 'Contacto sin nombre'
  return txt(c.ciudad) ? `${nombre} — ${txt(c.ciudad)}` : nombre
}

/** Validación de un contacto capturado en la lista: nombre obligatorio. */
export function errorContacto(c: Partial<ContactoProveedor>): string | null {
  if (contactoVacio(c)) return null          // fila vacía: se descarta al guardar
  return txt(c.nombre) ? null : 'El nombre del contacto es obligatorio'
}

// ── Responsable de IVA (dic-2026) ──────────────────────────────────────────

export type OpcionResponsableIva = 'si' | 'no' | 'sin_confirmar'
export const OPCIONES_RESPONSABLE_IVA: OpcionResponsableIva[] = ['si', 'no', 'sin_confirmar']
export const RESPONSABLE_IVA_LABEL: Record<OpcionResponsableIva, string> = {
  si: 'Sí',
  no: 'No',
  sin_confirmar: 'Sin confirmar',
}

/** Lee el campo con tolerancia: solo `true`/`false` literales cuentan; todo lo
 *  demás (ausente, null, basura) es DESCONOCIDO. */
export function responsableIvaDe(p: { responsable_iva?: unknown } | null | undefined): boolean | undefined {
  const v = p?.responsable_iva
  return v === true ? true : v === false ? false : undefined
}

export function opcionResponsableIva(v: boolean | undefined): OpcionResponsableIva {
  return v === true ? 'si' : v === false ? 'no' : 'sin_confirmar'
}

/** Valor a escribir: Sí/No → booleano; «Sin confirmar» → AUSENTE (`null` le
 *  dice al caller: no escribir en create / deleteField en update). */
export function valorResponsableIva(o: OpcionResponsableIva): boolean | null {
  return o === 'si' ? true : o === 'no' ? false : null
}

/** Campos del formulario de registro que valida `validarProveedorNuevo`. */
export interface DatosProveedorNuevo {
  identificacion: string
  razon_social: string
  contactoNombre: string
  banco: string
  tipoCuenta: string
  numeroCuenta: string
  rutFile: boolean
  certFile: boolean
}

/**
 * Validación PURA del formulario de "Nuevo proveedor". Devuelve un mapa de
 * errores por campo (vacío = formulario válido). No consulta Firestore — el
 * chequeo de duplicados contra la lista cargada en UI y el respaldo
 * server-side en la transacción son responsabilidad del componente.
 */
export function validarProveedorNuevo(d: DatosProveedorNuevo): Record<string, string> {
  const errores: Record<string, string> = {}

  if (normalizarIdentificacion(d.identificacion) === '') {
    errores.identificacion = 'La identificación es obligatoria'
  }
  if (!d.razon_social.trim()) {
    errores.razon_social = 'La razón social es obligatoria'
  }
  if (!d.banco.trim()) {
    errores.banco = 'El banco es obligatorio'
  }
  if (!d.tipoCuenta.trim()) {
    errores.tipoCuenta = 'El tipo de cuenta es obligatorio'
  }
  if (!d.numeroCuenta.trim()) {
    errores.numeroCuenta = 'El número de cuenta es obligatorio'
  }
  if (!d.rutFile) {
    errores.rutFile = 'El RUT es obligatorio'
  }
  if (!d.certFile) {
    errores.certFile = 'La certificación bancaria es obligatoria'
  }

  return errores
}
