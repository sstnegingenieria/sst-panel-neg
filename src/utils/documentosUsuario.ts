// Enlaces de los documentos que el técnico sube desde la app. La app los guarda
// en `users/{uid}.documentos.*`; se mira también la raíz por si existiera alguno.
// Solo https: el dueño de la cuenta puede escribir esos campos.

export type CampoDocumento = 'cedula_url' | 'seguridad_social_url' | 'curso_alturas_url'

export type DocumentosDeLaApp = Partial<Record<CampoDocumento, string | null>>

export function urlDocumento(
  usuario: DocumentosDeLaApp & { documentos?: DocumentosDeLaApp | null },
  campo: CampoDocumento,
): string | undefined {
  const url = usuario.documentos?.[campo] || usuario[campo]
  return url && url.startsWith('https://') ? url : undefined
}
