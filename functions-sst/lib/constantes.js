'use strict';

/**
 * Sube este número cuando cambie CÓMO se clasifica o se une: entra en las dos
 * claves, así que todo permiso se vuelve a evaluar en su siguiente escritura.
 */
const VERSION_ALGORITMO = 1;

const TIPOS_PERMISO = Object.freeze([
  'permiso_alturas',
  'permiso_caliente',
  'permiso_electrico',
  'permiso_espacios_confinados',
]);

const MAX_BYTES_ORIGEN = 25 * 1024 * 1024;
const MAX_HISTORIAL = 20;
const PREFIJO_UNIFICADOS = 'permisos_unificados';

const MOTIVOS = Object.freeze({
  FALTA_APERTURA: 'falta_apertura',
  SIN_APERTURA_ORIGINAL: 'sin_apertura_original',
  CIERRE_APP_ANTERIOR: 'cierre_app_anterior',
  CIERRE_AMBIGUO: 'cierre_completo_ambiguo',
  PDF_URL_AJENO: 'pdf_url_ajeno',
  RUTA_INVALIDA: 'ruta_invalida',
  ORIGEN_NO_ENCONTRADO: 'origen_no_encontrado',
  PDF_ILEGIBLE: 'pdf_ilegible',
});

/** Campos que SOLO escribe esta función (y el script). Las reglas los vedan al cliente. */
const CAMPOS_PROTEGIDOS = Object.freeze([
  'pdf_unificado_url',
  'pdf_unificado_storage_path',
  'pdf_unificado_sha256',
  'unificacion',
  'unificacion_historial',
]);

module.exports = {
  VERSION_ALGORITMO,
  TIPOS_PERMISO,
  MAX_BYTES_ORIGEN,
  MAX_HISTORIAL,
  PREFIJO_UNIFICADOS,
  MOTIVOS,
  CAMPOS_PROTEGIDOS,
};
